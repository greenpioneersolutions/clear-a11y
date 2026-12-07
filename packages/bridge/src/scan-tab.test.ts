import { access } from 'node:fs/promises';
import { ScanResultSchema } from '@clear-a11y/core';
import type { Logger } from '@clear-a11y/browser';
import type { LivePageScanResult, scanLivePage } from '@clear-a11y/runner';
import type { Browser } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { liveToScanResult, runTabScan, type TabScanDeps } from './scan-tab.js';

// The tests never log; a bare stub stands in for the Logger.
const log = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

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

function setup(opts: { noPage?: boolean; scanError?: Error } = {}) {
  const page = {
    evaluate: vi.fn(async () => [['k', 'v']]),
    url: () => 'https://example.com/current',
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
  const deps: TabScanDeps = {
    endpoint: 'ws://127.0.0.1:1/x',
    tabCommand,
    log,
    progress: (m) => events.push(m),
    connect: async () => browser,
    scanLive: scanLive as unknown as typeof scanLivePage,
  };
  return { deps, close, calls, events, tabCommand };
}

const request = { id: 's1', url: 'https://example.com/', interactive: false };

describe('runTabScan', () => {
  it('does not touch cookies or pass a storage state when not interactive', async () => {
    const { deps, calls, tabCommand, close } = setup();
    const out = await runTabScan(request, deps);
    expect(tabCommand).not.toHaveBeenCalled();
    expect(calls[0]?.isolatedStorageState).toBeUndefined();
    expect(out.html).toContain('<html');
    expect(close).toHaveBeenCalledOnce();
  });

  it('copies the session into a temp file for interactive scans and removes it afterwards', async () => {
    const { deps, calls, tabCommand } = setup();
    await runTabScan({ ...request, interactive: true }, deps);
    expect(tabCommand).toHaveBeenCalledWith('Network.getCookies', {
      urls: ['https://example.com/current'],
    });
    const path = calls[0]?.isolatedStorageState;
    expect(path).toEqual(expect.any(String));
    await expect(access(path as string)).rejects.toThrow();
  });

  it('fails clearly when there is no page, and still disconnects', async () => {
    const { deps, close } = setup({ noPage: true });
    await expect(runTabScan(request, deps)).rejects.toThrow('The tab is not available');
    expect(close).toHaveBeenCalledOnce();
  });

  it('cleans up and disconnects when the scan fails', async () => {
    const { deps, calls, close } = setup({ scanError: new Error('boom') });
    await expect(runTabScan({ ...request, interactive: true }, deps)).rejects.toThrow('boom');
    await expect(access(calls[0]?.isolatedStorageState as string)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it('reports progress in order', async () => {
    const { deps, events } = setup();
    await runTabScan(request, deps);
    expect(events).toEqual(['Connecting to your tab', 'Running checks']);
  });
});

describe('liveToScanResult', () => {
  it('produces a valid ScanResult', () => {
    const result = liveToScanResult(live, new Date().toISOString());
    expect(() => ScanResultSchema.parse(result)).not.toThrow();
    expect(result.targets).toEqual([live.url]);
  });
});
