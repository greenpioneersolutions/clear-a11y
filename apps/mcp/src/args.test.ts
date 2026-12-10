import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argsOptions, parseServerArgs } from './args.js';

// Loaded the way main.ts loads it (lazily), so the module-boundary rule stays satisfied.
const { createServer, optionsFromEnv } = await import('@clear-a11y/mcp-tools');

describe('parseServerArgs', () => {
  it('reads --config, -c and --config=', () => {
    expect(parseServerArgs([])).toEqual({});
    expect(parseServerArgs(['--config', 'a.json'])).toEqual({ config: 'a.json' });
    expect(parseServerArgs(['-c', 'a.json'])).toEqual({ config: 'a.json' });
    expect(parseServerArgs(['--config=a.json'])).toEqual({ config: 'a.json' });
  });

  it('refuses unknown options, positionals and --config without a file', () => {
    expect(() => parseServerArgs(['--nope'])).toThrow();
    expect(() => parseServerArgs(['a.json'])).toThrow();
    expect(() => parseServerArgs(['--config'])).toThrow();
  });
});

describe('argsOptions', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-mcp-args-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('has no config, so the server sends no run event, without --config', async () => {
    expect(await argsOptions([])).toEqual({});
    const mcp = createServer({ ...optionsFromEnv({}), ...(await argsOptions([])), cwd: dir });
    expect(mcp.context.analytics).toBeUndefined();
    await mcp.close();
  });

  it('reads the config file into ServerOptions.config', async () => {
    const file = join(dir, 'clear-a11y.config.json');
    const config = {
      analytics: { endpoint: 'https://a11y.internal.example/runs', tokenEnv: 'A11Y_TOKEN' },
    };
    writeFileSync(file, JSON.stringify(config));
    const options = await argsOptions(['--config', file]);
    expect(options).toEqual({ config });
    const mcp = createServer({ ...optionsFromEnv({}), ...options, cwd: dir });
    expect(mcp.context.analytics).toMatchObject(config.analytics);
    await mcp.close();
  });

  it('names the file when it cannot be read or parsed', async () => {
    await expect(argsOptions(['--config', join(dir, 'missing.json')])).rejects.toThrow(
      /cannot read --config .*missing\.json/,
    );
    writeFileSync(join(dir, 'bad.json'), '{ nope');
    await expect(argsOptions(['-c', join(dir, 'bad.json')])).rejects.toThrow(
      /cannot read --config .*bad\.json/,
    );
  });

  it('leaves an invalid config to createServer, which refuses it', async () => {
    const file = join(dir, 'c.json');
    writeFileSync(file, JSON.stringify({ analytics: { endpoint: 'not a url' } }));
    const options = await argsOptions(['--config', file]);
    expect(() => createServer({ ...options, cwd: dir })).toThrow();
  });

  it('writes nothing to stdout, which carries the protocol', async () => {
    const write = vi.spyOn(process.stdout, 'write');
    try {
      const file = join(dir, 'c.json');
      writeFileSync(file, JSON.stringify({ analytics: { endpoint: 'https://a.example/runs' } }));
      const mcp = createServer({ ...(await argsOptions(['--config', file])), cwd: dir });
      await mcp.close();
      await argsOptions(['--config', join(dir, 'missing.json')]).catch(() => undefined);
      expect(write).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  });
});
