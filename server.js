#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const API_KEY = env.API_KEY;
delete env.API_KEY;
const DIR = dirname(fileURLToPath(import.meta.url));
const READ_ONLY = env.READ_ONLY !== "false";

function resolveUrl(baseUrl, path) {
  if (typeof path !== "string" || !path.startsWith("/"))
    throw new Error(`Path must start with "/": ${path}`);
  const base = new URL(baseUrl.replace(/\/*$/, "/"));
  const url = new URL(base.href.slice(0, -1) + path);
  if (url.origin !== base.origin || !(url.pathname + "/").startsWith(base.pathname))
    throw new Error(`Path escapes the API base URL: ${path}`);
  return url;
}

function getOnly(spec) {
  const paths = {};
  for (const [path, item] of Object.entries(spec.paths ?? {}))
    if (item.get) paths[path] = { get: item.get, ...(item.parameters && { parameters: item.parameters }) };
  return { ...spec, paths };
}

async function request(o) {
  if (READ_ONLY && o.method !== "GET")
    throw new Error(`Read-only mode: ${o.method} ${o.path} is not allowed`);
  const url = resolveUrl(env.API_BASE_URL, o.path);
  for (const [k, v] of Object.entries(o.query ?? {}))
    if (v !== undefined) url.searchParams.set(k, String(v));

  const hasBody = o.body !== undefined;
  const headers = { accept: "application/json" };
  if (hasBody) headers["content-type"] = o.contentType ?? "application/json";
  if (env.AUTH_HEADER) headers[env.AUTH_HEADER] = API_KEY;

  const res = await fetch(url, {
    method: o.method,
    headers,
    body: !hasBody ? undefined : o.rawBody ? o.body : JSON.stringify(o.body),
    redirect: "manual",
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
}

const running = new Map();

let sandboxPromise;
const sandbox = () => (sandboxPromise ??= startSandbox());

async function startSandbox() {
  const [{ Miniflare, Response, convertV4MiniflareOptions }, { build }] = await Promise.all([import("miniflare"), import("esbuild")]);
  const { outputFiles } = await build({
    entryPoints: [join(DIR, "sandbox-worker.js")],
    bundle: true,
    format: "esm",
    write: false,
    external: ["cloudflare:*", "node:*"],
    logLevel: "silent",
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: [{ type: "ESModule", path: "sandbox-worker.mjs", contents: outputFiles[0].text }],
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
      workerLoaders: { LOADER: {} },
      port: 0,
      handleStructuredLogs: (log) => console.error(`[sandbox] ${log.message}`),
      serviceBindings: {
        HOST: async (req) => {
          try {
            const { id, provider, fn, args } = await req.json();
            const hostFn = running.get(id)?.[provider]?.[fn];
            if (!hostFn) throw new Error(`Unknown host function ${provider}.${fn}`);
            return Response.json({ result: await hostFn(...args) });
          } catch (e) {
            return Response.json({ error: String(e?.message ?? e) });
          }
        },
      },
    })
  );
  await mf.ready;
  return mf;
}

const executor = {
  async execute(code, providers) {
    const mf = await sandbox();
    const id = randomUUID();
    running.set(id, Object.fromEntries(providers.map((p) => [p.name, p.fns])));
    try {
      const res = await mf.dispatchFetch("http://sandbox/", {
        method: "POST",
        body: JSON.stringify({
          id,
          code,
          providers: providers.map((p) => ({ name: p.name, fns: Object.keys(p.fns) })),
        }),
      });
      return await res.json();
    } finally {
      running.delete(id);
    }
  },
};

function fail(message) {
  console.error(`code-mode-mcp: ${message}`);
  process.exit(1);
}

for (const key of ["SPEC", "API_BASE_URL"]) if (!env[key]) fail(`missing env ${key}`);
if (env.AUTH_HEADER && !API_KEY)
  fail("AUTH_HEADER is set but API_KEY is empty: did the Keychain read in the launch command fail?");

let spec;
try {
  spec = JSON.parse(await readFile(env.SPEC, "utf8"));
} catch (e) {
  fail(`could not load SPEC (${env.SPEC}), it must be an OpenAPI 3 JSON file: ${e.message}`);
}
if (READ_ONLY) spec = getOnly(spec);

const { openApiMcpServer } = await import("@cloudflare/codemode/mcp");
const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");

const server = openApiMcpServer({
  spec,
  executor,
  request,
  description: READ_ONLY ? "Read-only: only GET requests are allowed." : undefined,
});
await server.connect(new StdioServerTransport());

async function shutdown() {
  const mf = await sandboxPromise?.catch(() => undefined);
  await mf?.dispose().catch(() => {});
  process.exit(0);
}
process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
