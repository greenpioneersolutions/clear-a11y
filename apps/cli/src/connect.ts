import { readFile } from 'node:fs/promises';
import { startBridge, type Bridge, type BridgeOptions } from '@clear-a11y/bridge';
import { consoleLogger } from '@clear-a11y/browser';
import type { ClearA11yConfigInput } from '@clear-a11y/core';
import { InvalidArgumentError, type Command } from 'commander';
import { parseList } from './options.js';
import type { Io } from './program.js';

export interface ConnectFlags {
  port: number;
  host: string;
  extensionId?: string[];
  config?: string;
  out: string;
  /** Commander sets this to false for `--no-save`. */
  save: boolean;
}

/** Process-level hooks, injectable so tests need no real signals or exit. */
export interface ConnectHooks {
  /** Registers a one-shot handler for SIGINT and SIGTERM. */
  onSignal(handler: () => void): void;
  /** Ends the process once the bridge has closed. */
  exit(code: number): void;
}

const processHooks: ConnectHooks = {
  onSignal: (handler) => {
    process.once('SIGINT', handler);
    process.once('SIGTERM', handler);
  },
  exit: (code) => process.exit(code),
};

const portArg = (v: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new InvalidArgumentError('expected a port from 1 to 65535');
  }
  return n;
};

/** 0.0.0.0 or :: (the container image): the extension still reaches the bridge through 127.0.0.1. */
export function isWildcardHost(host: string): boolean {
  return host === '0.0.0.0' || host === '::' || host === '[::]';
}

/** Adds `clear-a11y connect` to the program. */
export function addConnectCommand(
  program: Command,
  io: Io,
  start: (options?: BridgeOptions) => Promise<Bridge> = startBridge,
  hooks: ConnectHooks = processHooks,
): void {
  program
    .command('connect')
    .description(
      'Run the Clear A11Y engine for the Chrome extension. The extension pairs with a one-time code printed here, then scans the tab you choose with every engine. Listens on this machine only.',
    )
    .option('--port <n>', 'port to listen on', portArg, 7341)
    .option(
      '--host <host>',
      'address to listen on (loopback only outside the container image)',
      '127.0.0.1',
    )
    .option(
      '--extension-id <list>',
      'extra extension IDs allowed to connect, comma-separated (for example a Chrome Web Store build)',
      parseList,
    )
    .option('-c, --config <file>', 'JSON config file')
    .option('-o, --out <dir>', 'folder for saved reports', '.clear-a11y/extension')
    .option('--no-save', 'do not save a report for each scan')
    .action(async (flags: ConnectFlags) => {
      const config: ClearA11yConfigInput = flags.config
        ? JSON.parse(await readFile(flags.config, 'utf-8'))
        : {};
      let bridge: Bridge;
      try {
        bridge = await start({
          host: flags.host,
          port: flags.port,
          extensionIds: flags.extensionId ?? [],
          config,
          ...(flags.save ? { outDir: flags.out } : {}),
          log: consoleLogger('warn'),
        });
      } catch (err) {
        if ((err as { code?: string }).code === 'EADDRINUSE') {
          io.err(`Port ${flags.port} is in use. Pass --port.\n`);
          io.setExitCode(1);
          return;
        }
        throw err;
      }

      const printCode = (code: string): void =>
        io.out(`Pairing code: ${code} (valid 10 minutes, single use)\n`);
      if (isWildcardHost(flags.host)) {
        io.out(`Clear A11Y engine listening on ws://127.0.0.1:${bridge.port}\n`);
        io.out(
          '(listening on all interfaces inside the container; map the port to 127.0.0.1 on the host)\n',
        );
      } else {
        io.out(`Clear A11Y engine listening on ${bridge.url}\n`);
      }
      printCode(bridge.pairing.displayCode);
      bridge.pairing.onNewCode(printCode);
      io.out('In the extension, choose Connect and enter the code.\n');
      io.out('Press Ctrl+C to stop.\n');

      hooks.onSignal(() => {
        void bridge.close().finally(() => hooks.exit(0));
      });
    });
}
