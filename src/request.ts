import type * as Mcp from "@cloudflare/codemode/mcp";
import { config } from "./config.ts";

function resolveUrl(baseUrl: string, path: string) {
  const base = new URL(baseUrl.replace(/\/*$/, "/"));
  const url = new URL(base.href.slice(0, -1) + path);

  if (!url.href.startsWith(base.href)) {
    throw new Error(`Path outside base URL: ${path}`);
  }

  return url;
}

export async function request(o: Mcp.RequestOptions) {
  if (config.READ_ONLY && o.method !== "GET") {
    throw new Error(`Read-only: ${o.method} not allowed`);
  }

  const url = resolveUrl(config.API_BASE_URL, o.path);

  for (const [k, v] of Object.entries(o.query ?? {})) {
    if (v !== undefined) {
      url.searchParams.set(k, String(v));
    }
  }

  const hasBody = o.body !== undefined;
  const headers: Record<string, string> = { accept: "application/json" };

  if (hasBody) {
    headers["content-type"] = o.contentType ?? "application/json";
  }

  const rawBody = o.body as BodyInit;

  const res = await fetch(url, {
    method: o.method,
    headers,
    body: !hasBody ? undefined : o.rawBody ? rawBody : JSON.stringify(o.body),
    redirect: "manual",
  });

  const data = await res
    .clone()
    .json()
    .catch(() => res.text());

  return { status: res.status, data };
}
