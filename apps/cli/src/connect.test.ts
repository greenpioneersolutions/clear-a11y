import type { Bridge, BridgeOptions } from '@clear-a11y/bridge';
import { Command } from 'commander';
import { addConnectCommand, isWildcardHost } from './connect.js';
import { run } from './program.js';

function setup(start?: (o?: BridgeOptions) => Promise<Bridge>) {
  const out: string[] = [];
  let code = 0;
  const listeners: Array<(c: string) => void> = [];
  let signal: (() => void) | undefined;
  const exits: number[] = [];
  const closed: string[] = [];
  const calls: Array<BridgeOptions | undefined> = [];
  // A minimal stand-in: connect only reads url, pairing and close.
  const bridge = {
    url: 'ws://127.0.0.1:7341',
    port: 7341,
    pairing: { displayCode: 'ABCD-EFGH', onNewCode: (l: (c: string) => void) => listeners.push(l) },
    close: async () => {
      closed.push('closed');
    },
  } as unknown as Bridge;
  const fake =
    start ??
    (async (o?: BridgeOptions) => {
      calls.push(o);
      return bridge;
    });
  const io = {
    out: (t: string) => out.push(t),
    err: (t: string) => out.push(t),
    setExitCode: (c: number) => {
      code = c;
    },
  };
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: io.out, writeErr: io.err });
  addConnectCommand(program, io, fake, {
    onSignal: (h) => {
      signal = h;
    },
    exit: (c) => exits.push(c),
  });
  return {
    program,
    out,
    calls,
    listeners,
    exits,
    closed,
    code: () => code,
    fire: () => signal?.(),
  };
}

describe('clear-a11y connect', () => {
  it('passes options through to the bridge', async () => {
    const s = setup();
    await s.program.parseAsync(
      [
        'connect',
        '--port',
        '7500',
        '--host',
        '0.0.0.0',
        '--extension-id',
        'abc,def',
        '-o',
        'reports',
      ],
      { from: 'user' },
    );
    expect(s.calls[0]).toMatchObject({
      port: 7500,
      host: '0.0.0.0',
      extensionIds: ['abc', 'def'],
      outDir: 'reports',
    });
  });

  it('uses defaults and omits outDir with --no-save', async () => {
    const a = setup();
    await a.program.parseAsync(['connect'], { from: 'user' });
    expect(a.calls[0]).toMatchObject({
      port: 7341,
      host: '127.0.0.1',
      outDir: '.clear-a11y/extension',
    });
    const b = setup();
    await b.program.parseAsync(['connect', '--no-save'], { from: 'user' });
    expect(b.calls[0]?.outDir).toBeUndefined();
  });

  it('prints the pairing code and reprints it for every new code', async () => {
    const s = setup();
    await s.program.parseAsync(['connect'], { from: 'user' });
    const text = s.out.join('');
    expect(text).toContain('Clear A11Y engine listening on ws://127.0.0.1:7341');
    expect(text).toContain('Pairing code: ABCD-EFGH (valid 10 minutes, single use)');
    expect(text).toContain('In the extension, choose Connect and enter the code.');
    expect(text).toContain('Press Ctrl+C to stop.');
    s.listeners[0]?.('WXYZ-2345');
    expect(s.out.join('')).toContain('Pairing code: WXYZ-2345');
  });

  it('prints a 127.0.0.1 address and a port-mapping note for a wildcard host', async () => {
    for (const host of ['0.0.0.0', '::']) {
      const s = setup();
      await s.program.parseAsync(['connect', '--host', host], { from: 'user' });
      const lines = s.out.join('').split('\n');
      const at = lines.indexOf('Clear A11Y engine listening on ws://127.0.0.1:7341');
      expect(at).toBeGreaterThanOrEqual(0);
      expect(lines[at + 1]).toBe(
        '(listening on all interfaces inside the container; map the port to 127.0.0.1 on the host)',
      );
    }
  });

  it('prints the bridge url without the note for a loopback host', async () => {
    const s = setup();
    await s.program.parseAsync(['connect'], { from: 'user' });
    expect(s.out.join('')).not.toContain('all interfaces');
  });

  it('recognizes wildcard hosts', () => {
    expect(isWildcardHost('0.0.0.0')).toBe(true);
    expect(isWildcardHost('::')).toBe(true);
    expect(isWildcardHost('[::]')).toBe(true);
    expect(isWildcardHost('127.0.0.1')).toBe(false);
    expect(isWildcardHost('localhost')).toBe(false);
  });

  it('closes the bridge and exits 0 on a signal', async () => {
    const s = setup();
    await s.program.parseAsync(['connect'], { from: 'user' });
    s.fire();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.closed).toEqual(['closed']);
    expect(s.exits).toEqual([0]);
  });

  it('gives a friendly message and exit code 1 when the port is in use', async () => {
    const s = setup(async () => {
      throw Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' });
    });
    await s.program.parseAsync(['connect'], { from: 'user' });
    expect(s.out.join('')).toContain('Port 7341 is in use. Pass --port.');
    expect(s.code()).toBe(1);
  });

  it('rejects an invalid port with a commander error', async () => {
    const out: string[] = [];
    const code = await run(['connect', '--port', 'nope'], {
      out: (t) => out.push(t),
      err: (t) => out.push(t),
      setExitCode: () => undefined,
    });
    expect(code).not.toBe(0);
    expect(out.join('')).toContain('expected a port');
  });
});
