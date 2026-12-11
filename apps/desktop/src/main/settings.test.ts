import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyPatch, defaultSettings, SettingsStore, toScanConfig } from './settings.js';

describe('settings', () => {
  it('defaults to provider none and no crawling', () => {
    expect(defaultSettings()).toEqual({
      ai: { provider: 'none' },
      analytics: { endpoint: '' },
      scan: { crawl: false, maxPages: 10 },
      browsers: {},
      index: { enabled: true },
    });
    expect(toScanConfig(defaultSettings())).toEqual({ crawl: { enabled: false, maxPages: 10 } });
  });

  it('keeps the scan index on by default and snapshots "off" into the scan config', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-settings-'));
    const file = join(dir, 'settings.json');
    // A settings file from before the setting existed loads with it on.
    await writeFile(file, JSON.stringify({ scan: { crawl: true, maxPages: 4 } }));
    expect((await new SettingsStore(file).get()).index).toEqual({ enabled: true });

    const off = await new SettingsStore(file).set({ index: { enabled: false } });
    expect(off.index).toEqual({ enabled: false });
    expect(off.scan).toEqual({ crawl: true, maxPages: 4 });
    expect(JSON.parse(await readFile(file, 'utf8')).index).toEqual({ enabled: false });
    expect((await new SettingsStore(file).get()).index).toEqual({ enabled: false });
    expect(toScanConfig(off)).toEqual({
      crawl: { enabled: true, maxPages: 4 },
      index: { enabled: false },
    });
    // A patch without `index` leaves it alone.
    expect(applyPatch(off, { scan: { maxPages: 2 } }).index).toEqual({ enabled: false });
  });

  it('accepts only a boolean enabled in the index patch', () => {
    expect(() =>
      applyPatch(defaultSettings(), { index: { enabled: 'no' as unknown as boolean } }),
    ).toThrow();
    expect(() =>
      applyPatch(defaultSettings(), {
        index: { enabled: true, path: '/etc/x' } as unknown as { enabled: boolean },
      }),
    ).toThrow();
  });

  it('builds an ai section with the env var name only', () => {
    const s = applyPatch(defaultSettings(), {
      ai: { provider: 'openai', model: 'gpt-5.1', apiKeyEnv: 'TEAM_OPENAI_KEY' },
    });
    expect(toScanConfig(s).ai).toEqual({
      provider: 'openai',
      model: 'gpt-5.1',
      apiKeyEnv: 'TEAM_OPENAI_KEY',
    });
  });

  it('replaces ai as a whole and clears the browsers folder with null', () => {
    let s = applyPatch(defaultSettings(), {
      ai: { provider: 'ollama', model: 'llama3.2-vision', baseUrl: 'http://127.0.0.1:11434' },
      browsers: { path: '/opt/browsers' },
    });
    s = applyPatch(s, { ai: { provider: 'none' }, browsers: { path: null } });
    expect(s.ai).toEqual({ provider: 'none' });
    expect(s.browsers).toEqual({});
  });

  it('persists, and survives a corrupt file by falling back to defaults', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-settings-'));
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    await store.set({ scan: { maxPages: 5 } });
    expect(JSON.parse(await readFile(file, 'utf8')).scan.maxPages).toBe(5);
    expect((await new SettingsStore(file).get()).scan.maxPages).toBe(5);

    await writeFile(file, '{ not json');
    expect(await new SettingsStore(file).get()).toEqual(defaultSettings());
    expect((await readdir(dir)).some((f) => f.startsWith('settings.json.corrupt-'))).toBe(true);
  });

  it('loads an old settings file without analytics, without quarantining it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-settings-'));
    const file = join(dir, 'settings.json');
    await writeFile(
      file,
      JSON.stringify({
        ai: { provider: 'none' },
        scan: { crawl: true, maxPages: 7 },
        browsers: {},
      }),
    );
    const loaded = await new SettingsStore(file).get();
    expect(loaded.analytics).toEqual({ endpoint: '' });
    expect(loaded.scan).toEqual({ crawl: true, maxPages: 7 });
    expect((await readdir(dir)).some((f) => f.startsWith('settings.json.corrupt-'))).toBe(false);
  });

  it('never stores a key: unknown fields such as apiKey are rejected', () => {
    expect(() =>
      applyPatch(defaultSettings(), {
        ai: { provider: 'anthropic', apiKey: 'sk-ant-x' } as unknown as { provider: 'anthropic' },
      }),
    ).toThrow();
  });

  it('accepts and persists analytics settings: endpoint, repo and a token variable NAME', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-settings-'));
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file);
    const analytics = {
      endpoint: 'https://a11y.example.com/runs',
      repo: 'acme/web',
      tokenEnv: 'A11Y_TOKEN',
    };
    await store.set({ analytics });
    expect(JSON.parse(await readFile(file, 'utf8')).analytics).toEqual(analytics);
    expect((await new SettingsStore(file).get()).analytics).toEqual(analytics);
  });

  it('rejects a bad endpoint and a token value in place of a variable name', () => {
    expect(() => applyPatch(defaultSettings(), { analytics: { endpoint: 'ftp://x' } })).toThrow();
    expect(() =>
      applyPatch(defaultSettings(), {
        analytics: { endpoint: '', tokenEnv: 'abc def' },
      }),
    ).toThrow();
    expect(() =>
      applyPatch(defaultSettings(), {
        analytics: { endpoint: '', token: 'x' } as unknown as { endpoint: string },
      }),
    ).toThrow();
  });
});
