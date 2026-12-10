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
  /**
   * The origin the user opted in to interactive checks for, as the extension saw it when it sent the
   * scan. Interactive engines run only if the tab is still on this origin when the scan starts.
   */
  interactiveOrigin?: string;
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
  /** How long to wait for the tab's localStorage. Defaults to LOCAL_STORAGE_TIMEOUT_MS; tests shorten it. */
  localStorageTimeoutMs?: number;
  /** Injection points for tests. */
  connect?: (endpoint: string) => Promise<Browser>;
  scanLive?: typeof scanLivePage;
  writeReports?: typeof writeReports;
}

export interface TabScanOutput {
  result: ScanResult;
  html: string;
  savedTo?: string;
  /**
   * Whether the interactive engines ran (the user opted in and the tab was still on that origin).
   * Run analytics count a scan without them as narrowed to some engines; a missing value counts
   * the same way.
   */
  interactive?: boolean;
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
    ...(live.incompleteFamilies?.length ? { incompleteFamilies: live.incompleteFamilies } : {}),
    ...(live.incompletePages?.length ? { incompletePages: live.incompletePages } : {}),
  };
}

function stamp(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  );
}

/**
 * Reading localStorage goes through page.evaluate over the relay, which has no timeout of its own: if
 * Playwright never learns the tab's execution context, it waits forever. That happened in CI when the relay
 * let an event overtake the frame-tree reply (fixed in RelayCore); this stays as a safeguard. The copy is
 * best-effort, so give up on it after this long and scan with the cookies alone, instead of holding the
 * scan until SCAN_TIMEOUT_MS.
 */
export const LOCAL_STORAGE_TIMEOUT_MS = 10_000;

export const LOCAL_STORAGE_SKIPPED =
  "Could not read the tab's localStorage in time; interactive checks run with its cookies only";

/** Settles with `fallback` if `promise` has not settled after `ms`, and never leaves a timer behind. */
async function settleWithin<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export const INTERACTIVE_ORIGIN_CHANGED =
  'This tab is on a different site from the one you allowed interactive checks for. Running the other checks.';

/** The origin of a URL, or undefined when it has none (about:blank, data:, a malformed URL). */
function originOf(url: string): string | undefined {
  try {
    const origin = new URL(url).origin;
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

/**
 * Security model item 6, checked when the scan starts: interactive engines only when the tab is still on
 * the origin the user opted in to. The tab may have navigated between the click and this moment.
 */
export function interactiveAllowedFor(request: TabScanRequest, pageUrl: string): boolean {
  if (!request.interactive || request.interactiveOrigin === undefined) return false;
  const origin = originOf(pageUrl);
  return origin !== undefined && origin === request.interactiveOrigin;
}

/** Scans the user's tab through the relay; interactive engines get a copy of the tab's session. */
export async function runTabScan(
  request: TabScanRequest,
  deps: TabScanDeps,
): Promise<TabScanOutput> {
  const startedAt = new Date();
  const connect = deps.connect ?? ((endpoint: string) => chromium.connectOverCDP(endpoint));
  const scanLive = deps.scanLive ?? scanLivePage;
  const saveReports = deps.writeReports ?? writeReports;
  let tmp: Awaited<ReturnType<typeof writeTempStorageState>> | undefined;
  let browser: Browser | undefined;
  try {
    deps.progress('Connecting to your tab');
    browser = await connect(deps.endpoint);
    const page = browser.contexts()[0]?.pages()[0];
    if (!page) throw new Error('The tab is not available. Reload it and scan again.');

    // Cookies, the storage-state origin and the opt-in check all use the page's current URL, so they
    // describe the same origin even if the tab navigated after the scan was requested.
    const pageUrl = page.url();
    const interactive = interactiveAllowedFor(request, pageUrl);
    if (request.interactive && !interactive) {
      deps.log.warn('Interactive checks skipped: the tab is not on the opted-in origin', {
        id: request.id,
      });
      deps.progress(INTERACTIVE_ORIGIN_CHANGED);
    }

    if (interactive) {
      const response = (await deps.tabCommand('Network.getCookies', {
        urls: [pageUrl],
      })) as { cookies?: CdpCookie[] } | undefined;
      const entries = await settleWithin(
        page.evaluate(() => Object.entries(localStorage)).catch((): Array<[string, string]> => []),
        deps.localStorageTimeoutMs ?? LOCAL_STORAGE_TIMEOUT_MS,
        (): Array<[string, string]> => {
          deps.log.warn(LOCAL_STORAGE_SKIPPED, { id: request.id });
          return [];
        },
      );
      tmp = await writeTempStorageState(toStorageState(response?.cookies ?? [], pageUrl, entries));
    }

    deps.progress('Running checks');
    const live = await scanLive(page, {
      ...(deps.config ? { config: deps.config } : {}),
      interactive,
      // This is the user's own tab: a screenshot would pause its animations and resize it.
      screenshotsInPlace: false,
      ...(tmp ? { isolatedStorageState: tmp.path } : {}),
      log: deps.log,
    });
    const result = liveToScanResult(live, startedAt.toISOString());
    const html = toHtml(result);
    let savedTo: string | undefined;
    if (deps.outDir) {
      const dir = join(deps.outDir, `${stamp(startedAt)}-${request.id}`);
      try {
        await saveReports(result, dir, ['json', 'html']);
        savedTo = dir;
      } catch (error) {
        // A folder the bridge cannot write to (for example a Docker bind mount owned by another user)
        // must not cost the user their scan: the panel still gets the result, just not a saved copy.
        deps.log.warn('Could not save the scan report; the result is still sent to the extension', {
          id: request.id,
          dir,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { result, html, ...(savedTo ? { savedTo } : {}), interactive };
  } finally {
    await tmp?.cleanup().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
