#!/usr/bin/env node
import { openApiMcpServer } from "@cloudflare/codemode/mcp";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { fail } from "./fail.ts";
import { request } from "./request.ts";
import { executor, stopRuntime } from "./sandbox/executor.ts";
import { loadSpec } from "./spec.ts";

const spec = await loadSpec().catch((e) =>
  fail(`Cannot load SPEC: ${e.message}`),
);

const server = openApiMcpServer({ spec, executor, request });

await server.connect(new StdioServerTransport());

async function shutdown() {
  await stopRuntime();
  process.exit(0);
}

process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
