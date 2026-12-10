import { parseArgs } from 'node:util';
import { readConfigFile } from '@clear-a11y/runner';

export const USAGE = 'Usage: clear-a11y-mcp [--config <file>]';

/** The stdio server's command-line options. */
export interface ServerArgs {
  /** `--config <file>` (`-c`): a Clear A11Y JSON config whose `analytics` section is used. */
  config?: string;
}

/** Parses the command line (without node and the script). Throws on unknown options. */
export function parseServerArgs(argv: readonly string[]): ServerArgs {
  const { values } = parseArgs({
    args: [...argv],
    options: { config: { type: 'string', short: 'c' } },
    strict: true,
    allowPositionals: false,
  });
  return values.config ? { config: values.config } : {};
}

/**
 * The `ServerOptions` the command line adds. With `--config <file>`, the file is read the way the
 * CLI reads it and becomes `ServerOptions.config`: only its `analytics` section is used, to send
 * opt-in run events (ADR 0031). Without it, no event is ever sent. (Kept free of
 * `@clear-a11y/mcp-tools`, which main.ts loads lazily after moving console output to stderr.)
 */
export async function argsOptions(
  argv: readonly string[],
): Promise<{ config?: Awaited<ReturnType<typeof readConfigFile>> }> {
  const args = parseServerArgs(argv);
  if (!args.config) return {};
  const config = await readConfigFile(args.config).catch((err: unknown) => {
    throw new Error(
      `cannot read --config ${args.config}: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  return { config };
}
