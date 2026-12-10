import { access } from 'node:fs/promises';
import { ScanResultSchema } from '@clear-a11y/core';
import { silentLogger } from '@clear-a11y/browser';
import type { LivePageScanResult, scanLivePage } from '@clear-a11y/runner';
import type { Browser } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import {
  INTERACTIVE_ORIGIN_CHANGED,
  interactiveAllowedFor,
  LOCAL_STORAGE_SKIPPED,
  liveToScanResult,
  runTabScan,
  type TabScanDeps,
} from './scan-tab.js';

const log = silentLogger;

const live: LivePageScanResult = {
  url: 'https://example.com/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
  findings: [],
  pages: [{ url: 'https://example.com/', viewport: 'desktop', states: ['default'], title: 'Ex' }],
  errors: [],
  passes: [],
  resolved: [],
};

function setup(
  opts: { noPage?: boolean; scanError?: Error; pageUrl?: string; evaluateHangs?: boolean } = {},
) {
  const page = {
    evaluate: vi.fn((): Promise<Array<[string, string]>> =>
      opts.evaluateHangs ? new Promise(() => undefined) : Promise.resolve([['k', 'v']]),
    ),
    url: () => opts.pageUrl ?? 'https://example.com/current',
  };
  const close = vi.fn(async () => undefined);
  const browser = {
    contexts: () => [{ pages: () => (opts.noPage ? [] : [page]) }],
    close,
  } as unknown as Browser;
  const calls: Array<Parameters<typeof scanLivePage>[1]> = [];
  const scanLive = vi.fn(async (_page: unknown, options: Parameters<typeof scanLivePage>[1]) => {
    calls.push(options);
    if (opts.scanError) throw opts.scanError;
    return live;
  });
  const events: string[] = [];
  const tabCommand = vi.fn(async () => ({
    cookies: [
      {
        name: 'sid',
        value: 'x',
        domain: 'example.com',
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: true,
        session: true,
      },
    ],
  }));
  const warnings: string[] = [];
  const deps: TabScanDeps = {
    endpoint: 'ws://127.0.0.1:1/x',
    tabCommand,
    log: { ...log, warn: (message: string) => warnings.push(message) },
    progress: (m) => events.push(m),
    connect: async () => browser,
    scanLive: scanLive as unknown as typeof scanLivePage,
  };
  return { deps, close, calls, events, tabCommand, warnings };
}

const request = { id: 's1', url: 'https://example.com/', interactive: false };
const interactiveRequest = {
  ...request,
  interactive: true,
  interactiveOrigin: 'https://example.com',
};

describe('runTabScan', () => {
  it('does not touch cookies or pass a storage state when not interactive', async () => {
    const { deps, calls, tabCommand, close } = setup();
    const out = await runTabScan(request, deps);
    expect(tabCommand).not.toHaveBeenCalled();
    expect(calls[0]?.isolatedStorageState).toBeUndefined();
    expect(out.html).toContain('<html');
    expect(out.interactive).toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });

  it('takes no screenshots on the user tab, interactive or not', async () => {
    const { deps, calls } = setup();
    await runTabScan(request, deps);
    await runTabScan(interactiveRequest, deps);
    expect(calls.map((c) => c?.screenshotsInPlace)).toEqual([false, false]);
  });

  it('copies the session into a temp file for interactive scans and removes it afterwards', async () => {
    const { deps, calls, tabCommand } = setup();
    const out = await runTabScan(interactiveRequest, deps);
    expect(calls[0]?.interactive).toBe(true);
    // Run analytics read this to tell a full Local scan from one narrowed to some engines.
    expect(out.interactive).toBe(true);
    expect(tabCommand).toHaveBeenCalledWith('Network.getCookies', {
      urls: ['https://example.com/current'],
    });
    const path = calls[0]?.isolatedStorageState;
    expect(path).toEqual(expect.any(String));
    await expect(access(path as string)).rejects.toThrow();
  });

  it('does not hang when reading localStorage never settles: scans with cookies only, and says why', async () => {
    // Seen in CI: page.evaluate through the relay can wait forever for the tab's execution context.
    const { deps, calls, warnings, events } = setup({ evaluateHangs: true });
    const out = await runTabScan(interactiveRequest, { ...deps, localStorageTimeoutMs: 20 });
    expect(out.result.tool.name).toBe('clear-a11y');
    expect(calls[0]?.interactive).toBe(true);
    expect(calls[0]?.isolatedStorageState).toEqual(expect.any(String));
    expect(warnings).toContain(LOCAL_STORAGE_SKIPPED);
    expect(events).toContain('Running checks');
  });

  it('fails clearly when there is no page, and still disconnects', async () => {
    const { deps, close } = setup({ noPage: true });
    await expect(runTabScan(request, deps)).rejects.toThrow('The tab is not available');
    expect(close).toHaveBeenCalledOnce();
  });

  it('cleans up and disconnects when the scan fails', async () => {
    const { deps, calls, close } = setup({ scanError: new Error('boom') });
    await expect(runTabScan(interactiveRequest, deps)).rejects.toThrow('boom');
    await expect(access(calls[0]?.isolatedStorageState as string)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it('runs read-only when the tab left the opted-in origin, and says so', async () => {
    const { deps, calls, tabCommand, events, warnings } = setup({
      pageUrl: 'https://evil.test/after-redirect',
    });
    const out = await runTabScan(interactiveRequest, deps);
    expect(calls[0]?.interactive).toBe(false);
    expect(out.interactive).toBe(false);
    expect(calls[0]?.isolatedStorageState).toBeUndefined();
    // No cookies are read for a site the user did not opt in to.
    expect(tabCommand).not.toHaveBeenCalled();
    expect(events).toContain(INTERACTIVE_ORIGIN_CHANGED);
    expect(warnings).toHaveLength(1);
    expect(out.result.findings).toEqual([]);
  });

  it('runs read-only when an interactive scan carries no opted-in origin', async () => {
    const { deps, calls, tabCommand } = setup();
    await runTabScan({ ...request, interactive: true }, deps);
    expect(calls[0]?.interactive).toBe(false);
    expect(tabCommand).not.toHaveBeenCalled();
  });

  it('still returns the result when saving the report fails', async () => {
    const { deps, warnings, close } = setup();
    const writeReports = vi.fn(async () => {
      throw new Error("EACCES: permission denied, mkdir '/data/extension'");
    });
    const out = await runTabScan(request, {
      ...deps,
      outDir: '/data/extension',
      writeReports: writeReports as unknown as NonNullable<TabScanDeps['writeReports']>,
    });
    expect(writeReports).toHaveBeenCalledOnce();
    expect(out.result.targets).toEqual([live.url]);
    expect(out.html).toContain('<html');
    expect(out.savedTo).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(close).toHaveBeenCalledOnce();
  });

  it('reports where the report was saved when saving works', async () => {
    const { deps } = setup();
    const writeReports = vi.fn(async () => []);
    const out = await runTabScan(request, {
      ...deps,
      outDir: '/data/extension',
      writeReports: writeReports as unknown as NonNullable<TabScanDeps['writeReports']>,
    });
    expect(out.savedTo).toMatch(/^\/data\/extension\/\d{8}-\d{6}-s1$/);
  });

  it('reports progress in order', async () => {
    const { deps, events } = setup();
    await runTabScan(request, deps);
    expect(events).toEqual(['Connecting to your tab', 'Running checks']);
  });
});

describe('interactiveAllowedFor', () => {
  const req = {
    id: 's',
    url: 'https://a.test/',
    interactive: true,
    interactiveOrigin: 'https://a.test',
  };

  it('allows the opted-in origin, on any path', () => {
    expect(interactiveAllowedFor(req, 'https://a.test/deep/page?q=1')).toBe(true);
  });

  it('refuses another origin, scheme or port', () => {
    expect(interactiveAllowedFor(req, 'https://b.test/')).toBe(false);
    expect(interactiveAllowedFor(req, 'http://a.test/')).toBe(false);
    expect(interactiveAllowedFor(req, 'https://a.test:8443/')).toBe(false);
  });

  it('refuses pages without an origin and requests without opt-in', () => {
    expect(interactiveAllowedFor(req, 'about:blank')).toBe(false);
    expect(interactiveAllowedFor(req, 'not a url')).toBe(false);
    expect(interactiveAllowedFor({ ...req, interactive: false }, 'https://a.test/')).toBe(false);
    const noOrigin = { id: 's', url: 'https://a.test/', interactive: true };
    expect(interactiveAllowedFor(noOrigin, 'https://a.test/')).toBe(false);
  });
});

describe('liveToScanResult', () => {
  it('produces a valid ScanResult', () => {
    const result = liveToScanResult(live, new Date().toISOString());
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    expect(result.targets).toEqual([live.url]);
    expect(result).not.toHaveProperty('incompletePages');
  });

  it('keeps the page views an engine ran out of time on (ADR 0026)', () => {
    const incompletePages = [
      {
        url: live.url,
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-at',
        reason: 'time-budget' as const,
      },
    ];
    const result = liveToScanResult({ ...live, incompletePages }, new Date().toISOString());
    expect(ScanResultSchema.parse(result).incompletePages).toEqual(incompletePages);
  });
});
