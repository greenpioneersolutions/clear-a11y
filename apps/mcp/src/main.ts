#!/usr/bin/env node
// stdout is the JSON-RPC channel: anything else written there breaks the protocol. Send every
// console method to stderr before loading the scanner and its dependencies.
for (const method of ['log', 'info', 'debug', 'trace', 'dir'] as const) {
  console[method] = console.error;
}

const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
const { createServer, optionsFromEnv } = await import('@clear-a11y/mcp-tools');
const { argsOptions, USAGE } = await import('./args.js');

let mcp: ReturnType<typeof createServer>;
try {
  // `--config <file>`: its `analytics` section turns on opt-in run events (ADR 0031). An invalid
  // file stops the server here, with the reason on stderr.
  mcp = createServer({ ...optionsFromEnv(), ...(await argsOptions(process.argv.slice(2))) });
} catch (err) {
  process.stderr.write(
    `[clear-a11y] failed to start: ${err instanceof Error ? err.message : String(err)}\n${USAGE}\n`,
  );
  process.exit(2);
}
let closing = false;
const shutdown = async (code = 0) => {
  if (closing) return;
  closing = true;
  await mcp.close();
  process.exit(code);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
process.stdin.on('close', () => void shutdown());

try {
  await mcp.server.connect(new StdioServerTransport());
  process.stderr.write(`[clear-a11y] mcp server ready on stdio\n`);
} catch (err) {
  process.stderr.write(`[clear-a11y] failed to start: ${String(err)}\n`);
  await shutdown(1);
}
