import {
  FindingListSchema,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ScanResult,
} from '@clear-a11y/core';
import type { TabInfo } from '../shared/messages.js';
import type { SoloGlobal, SoloPage } from '../solo/api.js';
import type { ScriptingLike } from './scripting.js';
import { isRecord } from './util.js';

export const TOOL_NAME = 'clear-a11y-extension';
export const UNSCANNABLE_MESSAGE = 'Chrome does not let extensions check this page.';
const NO_RESULT_MESSAGE = 'The check did not finish on this page. Reload the page and try again.';
const BAD_RESULT_MESSAGE = 'The page returned results Clear A11Y could not read. Reload the page and try again.';

/**
 * Chrome blocks extensions from scripting its own pages (`chrome://`, the Web Store) and, by default,
 * `file:` URLs. Only http(s) pages outside the Web Store can be checked.
 */
export function isScannableUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.hostname === 'chromewebstore.google.com') return false;
  if (parsed.hostname === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) return false;
  return true;
}

export interface SoloPageResult {
  findings: unknown;
  viewport: string;
  title: string;
}

/**
 * Runs inside the page's ISOLATED world (serialized by chrome.scripting): no imports, no closures.
 * Reads the viewport size, then runs the static engine that solo.js installed.
 */
export async function soloScanInPage(page: SoloPage): Promise<SoloPageResult> {
  const viewport = `${String(globalThis.innerWidth)}x${String(globalThis.innerHeight)}`;
  const solo = (globalThis as SoloGlobal).__clearA11ySolo;
  if (!solo) throw new Error('The Clear A11Y checker did not load on this page.');
  const findings = await solo.scan({ ...page, viewport });
  return { findings, viewport, title: globalThis.document.title };
}

export interface SoloOptions {
  /** The extension version, for `tool.version`. */
  version?: string;
  /** Clock, for tests. */
  now?: () => Date;
}

/** Solo mode: runs the static (axe-core) engine in the tab and wraps its findings in a ScanResult. */
export async function runSoloScan(
  tab: TabInfo,
  scripting: ScriptingLike,
  options: SoloOptions = {},
): Promise<ScanResult> {
  if (!isScannableUrl(tab.url)) throw new Error(UNSCANNABLE_MESSAGE);
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();

  await scripting.executeScript({
    target: { tabId: tab.id },
    world: 'ISOLATED',
    files: ['solo.js'],
  });
  const page: SoloPage = { url: tab.url, state: 'default' };
  const [first] = await scripting.executeScript({
    target: { tabId: tab.id },
    world: 'ISOLATED',
    func: soloScanInPage,
    args: [page],
  });

  const raw = first?.result;
  if (!isRecord(raw)) throw new Error(NO_RESULT_MESSAGE);
  const findings = FindingListSchema.safeParse(raw['findings']);
  if (!findings.success) throw new Error(BAD_RESULT_MESSAGE);
  const viewport =
    typeof raw['viewport'] === 'string' && /^\d+x\d+$/.test(raw['viewport']) ? raw['viewport'] : 'desktop';
  const pageTitle = typeof raw['title'] === 'string' && raw['title'] ? raw['title'] : tab.title;

  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: TOOL_NAME, version: options.version ?? '0.0.0' },
    startedAt,
    finishedAt: now().toISOString(),
    targets: [tab.url],
    pages: [
      {
        url: tab.url,
        viewport,
        states: ['default'],
        ...(pageTitle ? { title: pageTitle } : {}),
      },
    ],
    findings: findings.data,
    errors: [],
    summary: summarize(findings.data),
  };
}
