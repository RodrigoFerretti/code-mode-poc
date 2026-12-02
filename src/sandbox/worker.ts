import { DynamicWorkerExecutor } from "@cloudflare/codemode";
import type * as Codemode from "@cloudflare/codemode";
import type * as Types from "./types.ts";

interface Host {
  fetch(url: string, init: RequestInit): Promise<Response>;
}

interface Env {
  HOST: Host;
  LOADER: Codemode.DynamicWorkerExecutorOptions["loader"];
}

async function callHost(host: Host, call: Types.HostCall) {
  const body = JSON.stringify(call);
  const res = await host.fetch("http://host/", { method: "POST", body });
  const out = (await res.json()) as Types.HostReply;

  if (out.error) {
    throw new Error(out.error);
  }

  return out.result;
}

function standIn(host: Host, id: string, provider: string, fn: string) {
  return (...args: unknown[]) => callHost(host, { id, provider, fn, args });
}

function buildProvider(host: Host, id: string, provider: Types.ProviderNames) {
  const { name, fns } = provider;
  const entries = fns.map((fn) => [fn, standIn(host, id, name, fn)]);

  return { name, fns: Object.fromEntries(entries) };
}

export default {
  async fetch(req: Request, env: Env) {
    const { id, code, providers } = (await req.json()) as Types.SandboxRequest;
    const executor = new DynamicWorkerExecutor({ loader: env.LOADER });
    const resolved = providers.map((p) => buildProvider(env.HOST, id, p));
    const result = await executor.execute(code, resolved);

    return Response.json(result);
  },
};
