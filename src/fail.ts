export function fail(message: string): never {
  console.error(`code-mode-mcp: ${message}`);
  process.exit(1);
}
