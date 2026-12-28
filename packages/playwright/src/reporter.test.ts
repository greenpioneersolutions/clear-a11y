import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig, TestCase, TestResult } from '@playwright/test/reporter';
import { createFinding } from '@clear-a11y/core';
import { readIndex } from '@clear-a11y/reporter';
import { emptyPayload, mergePayloads } from './merge.js';
import ClearA11yReporter, { readPayload, toScanResult } from './reporter.js';

describe('readPayload', () => {
  it('reads clear-a11y-scan attachments and ignores everything else', async () => {
    const body = Buffer.from(JSON.stringify(emptyPayload()));
    expect(
      await readPayload({ name: 'clear-a11y-scan', contentType: 'application/json', body }),
    ).toEqual(emptyPayload());
    expect(
      await readPayload({ name: 'screenshot', contentType: 'image/png', body }),
    ).toBeUndefined();
  });

  it('keeps valid title views and drops malformed ones', async () => {
    const view = { url: 'http://a/x', viewport: 'd', title: 'Orders – Shop', heading: 'Orders' };
    const body = Buffer.from(
      JSON.stringify({ ...emptyPayload(), titleViews: [view, { url: 'http://a/y' }, 'junk'] }),
    );
    const read = await readPayload({
      name: 'clear-a11y-scan',
      contentType: 'application/json',
      body,
    });
    expect(read?.titleViews).toEqual([view]);
  });

  it('keeps valid page links and drops malformed ones', async () => {
    const links = { url: 'http://a/x', links: [{ href: 'http://a/y', text: 'Orders' }] };
    const body = Buffer.from(
      JSON.stringify({
        ...emptyPayload(),
        pageLinks: [links, { url: 'http://a/y', links: [{ href: 1 }] }, 'junk'],
      }),
    );
    const read = await readPayload({
      name: 'clear-a11y-scan',
      contentType: 'application/json',
      body,
    });
    expect(read?.pageLinks).toEqual([links]);
  });

  it('keeps valid control names and drops malformed ones', async () => {
    const names = { url: 'http://a/x', names: ['shoes', 'clothing', 'sale'] };
    const body = Buffer.from(
      JSON.stringify({
        ...emptyPayload(),
        controlNames: [names, { url: 'http://a/y', names: [1] }, 'junk'],
      }),
    );
    const read = await readPayload({
      name: 'clear-a11y-scan',
      contentType: 'application/json',
      body,
    });
    expect(read?.controlNames).toEqual([names]);
  });

  it('skips payloads from another version of the fixture', async () => {
    const body = Buffer.from(JSON.stringify({ ...emptyPayload(), version: 99 }));
    expect(
      await readPayload({ name: 'clear-a11y-scan', contentType: 'application/json', body }),
    ).toBeUndefined();
  });
});

describe('toScanResult', () => {
  it('builds a canonical ScanResult with targets and a summary', () => {
    const f = createFinding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://a/x', state: 'default', viewport: 'd' },
      target: { selector: '#b' },
      message: 'Button has no name.',
    });
    const merged = mergePayloads([
      {
        ...emptyPayload(),
        findings: [f],
        pages: [{ url: 'http://a/x', viewport: 'd', states: ['default'] }],
      },
    ]);
    const result = toScanResult(merged, { startedAt: '2026-12-05T00:00:00.000Z' });
    expect(result).toMatchObject({
      schemaVersion: 1,
      tool: { name: 'clear-a11y' },
      targets: ['http://a/x'],
      summary: { total: 1, byTier: { violation: 1, likely: 0, 'needs-review': 0 } },
      resolved: [],
    });
    expect(result.checked).toBeUndefined();
  });
});

describe('gap fields', () => {
  const entry = {
    url: 'http://a/x',
    state: 'default',
    viewport: 'd',
    engine: 'engine-keyboard',
    reason: 'time-budget' as const,
  };
  it('writes incompletePages and incompleteFamilies into the ScanResult when present', () => {
    const merged = mergePayloads([
      { ...emptyPayload(), incompletePages: [entry], incompleteFamilies: ['ai'] },
    ]);
    const result = toScanResult(merged, { startedAt: '2026-12-05T00:00:00.000Z' });
    expect(result.incompletePages).toEqual([entry]);
    expect(result.incompleteFamilies).toEqual(['ai']);
  });

  it('leaves them out when empty', () => {
    const result = toScanResult(mergePayloads([emptyPayload()]), { startedAt: 'x' });
    expect(result).not.toHaveProperty('incompletePages');
    expect(result).not.toHaveProperty('incompleteFamilies');
  });

  it('reads valid gap entries and drops only the malformed ones', async () => {
    const read = (p: object) =>
      readPayload({
        name: 'clear-a11y-scan',
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(p)),
      });
    const ok = await read({
      ...emptyPayload(),
      incompletePages: [entry],
      incompleteFamilies: ['pdf'],
    });
    expect(ok?.incompletePages).toEqual([entry]);
    expect(ok?.incompleteFamilies).toEqual(['pdf']);
    const bad = await read({
      ...emptyPayload(),
      incompletePages: [{ nope: 1 }],
      incompleteFamilies: ['x'],
    });
    expect(bad).toEqual(emptyPayload());
    const mixed = await read({
      ...emptyPayload(),
      incompletePages: [{ nope: 1 }, entry],
      incompleteFamilies: ['x', 'ai'],
    });
    expect(mixed?.incompletePages).toEqual([entry]);
    expect(mixed?.incompleteFamilies).toEqual(['ai']);
  });
});

describe('ClearA11yReporter analytics', () => {
  const attachment = () => ({
    name: 'clear-a11y-scan',
    contentType: 'application/json',
    body: Buffer.from(
      JSON.stringify({
        ...emptyPayload(),
        pages: [{ url: 'http://a/x', viewport: 'd', states: ['default'] }],
      }),
    ),
  });

  async function run(options: ConstructorParameters<typeof ClearA11yReporter>[0]) {
    const dir = await mkdtemp(join(tmpdir(), 'ca11y-reporter-'));
    const reporter = new ClearA11yReporter({
      outputDir: dir,
      summary: false,
      formats: ['json'],
      env: {},
      ...options,
    });
    // The test project lives in `dir`, so its scan index does too.
    reporter.onBegin({ configFile: join(dir, 'playwright.config.ts'), rootDir: dir } as FullConfig);
    reporter.onTestEnd({} as TestCase, { attachments: [attachment()] } as TestResult);
    try {
      await reporter.onEnd();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it('sends one partial playwright event when an endpoint is configured', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    await run({ analytics: { endpoint: 'http://localhost:9/runs', repo: 'acme/web' }, fetch });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://localhost:9/runs');
    const event = JSON.parse(String(init.body));
    expect(event).toMatchObject({ source: 'playwright', coverage: { scope: 'partial' } });
    expect(String(init.body)).not.toContain('http://a/x');
  });

  it('sends no page hashes: fixture scans run only some engines', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    await run({
      analytics: {
        endpoint: 'http://localhost:9/runs',
        repo: 'acme/web',
        pageHashes: true,
        pageHashSaltEnv: 'A11Y_SALT',
      },
      env: { A11Y_SALT: 'org-salt' },
      fetch,
    });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const event = JSON.parse(String(init.body));
    expect(event.coverage).toEqual({ scope: 'partial' });
  });

  it('sends nothing without an endpoint', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    await run({ analytics: {}, fetch });
    await run({ fetch });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends nothing when DO_NOT_TRACK is set', async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200 }));
    await run({
      analytics: { endpoint: 'http://localhost:9/runs', repo: 'acme/web' },
      fetch,
      env: { DO_NOT_TRACK: '1' },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('only warns when the send fails', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const fetch = vi.fn(async () => {
        throw new Error('down');
      });
      await expect(
        run({ analytics: { endpoint: 'http://localhost:9/runs', repo: 'acme/web' }, fetch }),
      ).resolves.toBeUndefined();
      expect(write).toHaveBeenCalledWith(expect.stringContaining('analytics event not sent'));
    } finally {
      write.mockRestore();
    }
  });
});

describe('ClearA11yReporter scan index (RFC 0002)', () => {
  const attachment = () => ({
    name: 'clear-a11y-scan',
    contentType: 'application/json',
    body: Buffer.from(
      JSON.stringify({
        ...emptyPayload(),
        pages: [{ url: 'http://a/x', viewport: 'd', states: ['default'] }],
      }),
    ),
  });

  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ca11y-reporter-index-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function run(options: ConstructorParameters<typeof ClearA11yReporter>[0] = {}) {
    const reporter = new ClearA11yReporter({ summary: false, env: {}, ...options });
    reporter.onBegin({ configFile: join(dir, 'playwright.config.ts'), rootDir: dir } as FullConfig);
    reporter.onTestEnd({} as TestCase, { attachments: [attachment()] } as TestResult);
    await reporter.onEnd();
  }

  it("adds one engine-narrowed playwright entry to the test project's index", async () => {
    await run();
    const { entries } = await readIndex(join(dir, '.clear-a11y', 'index.jsonl'));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      source: 'playwright',
      target: 'url',
      narrowed: 'engines',
      report: '../clear-a11y-report/report.json',
      pages: [{ url: 'http://a/x', state: 'default', viewport: 'd' }],
      optIn: [],
    });
    expect(entries[0]?.scanId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('honours index.path, relative to the Playwright config folder', async () => {
    await run({ index: { path: 'a11y/index.jsonl' } });
    const { entries } = await readIndex(join(dir, 'a11y', 'index.jsonl'));
    expect(entries[0]?.report).toBe('../clear-a11y-report/report.json');
  });

  it('writes nothing with index.enabled false', async () => {
    await run({ index: { enabled: false } });
    expect((await readIndex(join(dir, '.clear-a11y', 'index.jsonl'))).entries).toEqual([]);
  });

  it('warns and skips the entry without the json format', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await run({ formats: ['html'] });
      expect(write).toHaveBeenCalledWith(expect.stringContaining('add the json format'));
      expect((await readIndex(join(dir, '.clear-a11y', 'index.jsonl'))).entries).toEqual([]);
    } finally {
      write.mockRestore();
    }
  });
});
