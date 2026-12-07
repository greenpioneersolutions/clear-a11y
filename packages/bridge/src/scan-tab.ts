import { join } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import {
  checkedRecords,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ClearA11yConfigInput,
  type ScanResult,
} from '@clear-a11y/core';
import { toHtml, writeReports } from '@clear-a11y/reporter';
import { scanLivePage, VERSION, type LivePageScanResult } from '@clear-a11y/runner';
import { chromium, type Browser } from 'playwright';
import { toStorageState, writeTempStorageState, type CdpCookie } from './storage-state.js';

export interface TabScanRequest {
  id: string;
  url: string;
  title?: string;
  interactive: boolean;
}

export interface TabScanDeps {
  /** ws:// endpoint of this scan's relay, for chromium.connectOverCDP. */
  endpoint: string;
  /** Direct command to the tab (bypasses Playwright), for Network.getCookies. */
  tabCommand(method: string, params?: Record<string, unknown>): Promise<unknown>;
  config?: ClearA11yConfigInput;
  /** Reports are written to <outDir>/<yyyymmdd-hhmmss>-<id>/ when set. */
  outDir?: string;
  log: Logger;
  progress(message: string): void;
  /** Injection points for tests. */
  connect?: (endpoint: string) => Promise<Browser>;
  scanLive?: typeof scanLivePage;
}

export interface TabScanOutput {
  result: ScanResult;
  html: string;
  savedTo?: string;
}

/** The canonical ScanResult for one live page scan. */
export function liveToScanResult(live: LivePageScanResult, startedAt: string): ScanResult {
  const checked = checkedRecords(live.passes ?? []);
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: VERSION },
    startedAt,
    finishedAt: new Date().toISOString(),
    targets: [live.url],
    pages: live.pages,
    findings: live.findings,
    errors: live.errors,
    summary: summarize(live.findings, live.resolved),
    ...(live.resolved ? { resolved: live.resolved } : {}),
    ...(checked.length ? { checked } : {}),
  };
}

function stamp(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  );
}

/** Scans the user's tab through the relay; interactive engines get a copy of the tab's session. */
export async function runTabScan(
  request: TabScanRequest,
  deps: TabScanDeps,
): Promise<TabScanOutput> {
  const startedAt = new Date();
  const connect = deps.connect ?? ((endpoint: string) => chromium.connectOverCDP(endpoint));
  const scanLive = deps.scanLive ?? scanLivePage;
  let tmp: Awaited<ReturnType<typeof writeTempStorageState>> | undefined;
  let browser: Browser | undefined;
  try {
    deps.progress('Connecting to your tab');
    browser = await connect(deps.endpoint);
    const page = browser.contexts()[0]?.pages()[0];
    if (!page) throw new Error('The tab is not available. Reload it and scan again.');

    if (request.interactive) {
      // Cookies and the storage-state origin both come from the page's current URL, so they describe
      // the same origin even if the tab navigated after the scan was requested.
      const pageUrl = page.url();
      const response = (await deps.tabCommand('Network.getCookies', {
        urls: [pageUrl],
      })) as { cookies?: CdpCookie[] } | undefined;
      const entries = await page
        .evaluate(() => Object.entries(localStorage))
        .catch((): Array<[string, string]> => []);
      tmp = await writeTempStorageState(
        toStorageState(response?.cookies ?? [], pageUrl, entries),
      );
    }

    deps.progress('Running checks');
    const live = await scanLive(page, {
      ...(deps.config ? { config: deps.config } : {}),
      interactive: request.interactive,
      ...(tmp ? { isolatedStorageState: tmp.path } : {}),
      log: deps.log,
    });
    const result = liveToScanResult(live, startedAt.toISOString());
    const html = toHtml(result);
    let savedTo: string | undefined;
    if (deps.outDir) {
      savedTo = join(deps.outDir, `${stamp(startedAt)}-${request.id}`);
      await writeReports(result, savedTo, ['json', 'html']);
    }
    return { result, html, ...(savedTo ? { savedTo } : {}) };
  } finally {
    await tmp?.cleanup().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
