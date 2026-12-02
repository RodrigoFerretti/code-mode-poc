import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type * as Codemode from "@cloudflare/codemode";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import type * as Types from "./types.ts";

type HostFunctions = Codemode.ResolvedProvider["fns"];

const running = new Map<string, Record<string, HostFunctions>>();

function callHostFunction({ id, provider, fn, args }: Types.HostCall) {
  return running.get(id)![provider][fn](...args);
}

async function handleHostRequest(req: { json(): Promise<unknown> }) {
  return req
    .json()
    .then((call) => callHostFunction(call as Types.HostCall))
    .then((result) => Response.json({ result }))
    .catch((e) => Response.json({ error: String(e?.message ?? e) }));
}

let runtime: Promise<Miniflare> | undefined;

async function startRuntime() {
  const { outputFiles } = await build({
    entryPoints: [join(import.meta.dirname, "worker.ts")],
    bundle: true,
    format: "esm",
    write: false,
    external: ["cloudflare:*", "node:*"],
    logLevel: "silent",
  });

  const esmodule = {
    type: "ESModule" as const,
    path: "worker.mjs",
    contents: outputFiles[0].text,
  };

  const miniflare = new Miniflare(
    convertV4MiniflareOptions({
      modules: [esmodule],
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
      workerLoaders: { LOADER: {} },
      port: 0,
      handleStructuredLogs: (log) => console.error(`[sandbox] ${log.message}`),
      serviceBindings: { HOST: handleHostRequest },
    }),
  );

  await miniflare.ready;

  return miniflare;
}

export const executor: Codemode.Executor = {
  async execute(code, providersOrFns) {
    if (!runtime) {
      runtime = startRuntime();
    }

    const miniflare = await runtime;
    const providers = providersOrFns as Codemode.ResolvedProvider[];
    const id = randomUUID();

    running.set(id, Object.fromEntries(providers.map((p) => [p.name, p.fns])));

    const names: Types.ProviderNames[] = providers.map((p) => ({
      name: p.name,
      fns: Object.keys(p.fns),
    }));

    const body = JSON.stringify({ id, code, providers: names });

    return miniflare
      .dispatchFetch("http://sandbox/", { method: "POST", body })
      .then((res) => res.json() as Promise<Codemode.ExecuteResult>)
      .finally(() => running.delete(id));
  },
};

export async function stopRuntime() {
  const miniflare = await runtime;

  await miniflare?.dispose();
}
