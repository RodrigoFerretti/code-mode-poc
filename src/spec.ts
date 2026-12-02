import { readFile } from "node:fs/promises";
import { config } from "./config.ts";

type Spec = Record<string, unknown>;
type PathItem = { get?: object; parameters?: object };

function getOnly(spec: Spec): Spec {
  const items = (spec.paths ?? {}) as Record<string, PathItem>;
  const paths: Record<string, PathItem> = {};

  for (const [path, item] of Object.entries(items)) {
    if (item.get) {
      paths[path] = {
        get: item.get,
        ...(item.parameters && { parameters: item.parameters }),
      };
    }
  }

  return { ...spec, paths };
}

export async function loadSpec() {
  const spec: Spec = await readFile(config.SPEC, "utf8").then(JSON.parse);

  return config.READ_ONLY ? getOnly(spec) : spec;
}
