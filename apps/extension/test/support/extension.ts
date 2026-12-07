import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ScanResultSchema, type ClearA11yConfigInput, type ScanResult } from '@clear-a11y/core';
import { fixturesSiteDir, startStaticServer, type StaticServer } from '@clear-a11y/test-utils';
import { chromium, type BrowserContext, type Locator, type Page, type Worker } from 'playwright';

/** The built extension (`pnpm nx run extension:build`; test-integration depends on build). */
export const EXTENSION_DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

/** Long enough for a Local scan with the keyboard engine in its own browser; shorter than the test timeout. */
export const SCAN_TIMEOUT = 150_000;

/**
 * Bridge config for the Local tests: only the engines the tests assert on, so scans stay fast and
 * deterministic. `pdf` is off by default, AI is off (no provider) and personas need tasks.
 */
export const LOCAL_TEST_CONFIG: ClearA11yConfigInput = {
  engines: {
    static: true,
    keyboard: true,
    states: false,
    visual: false,
    at: false,
    widgets: false,
    voice: false,
    pdf: false,
  },
};

export interface LaunchedExtension {
  context: BrowserContext;
  /** The extension ID, read from the service worker's URL. */
  id: string;
  /** The current service worker (MV3 may stop and restart it). */
  serviceWorker(): Promise<Worker>;
  close(): Promise<void>;
}

/** The extension's service worker, waiting for it to start when there is none yet. */
export async function serviceWorkerOf(context: BrowserContext): Promise<Worker> {
  return (
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 30_000 }))
  );
}

/** Playwright Chromium (new headless, which supports extensions) with the built extension loaded. */
export async function launchWithExtension(): Promise<LaunchedExtension> {
  if (!existsSync(join(EXTENSION_DIST, 'manifest.json'))) {
    throw new Error(`No built extension in ${EXTENSION_DIST}. Run: pnpm nx run extension:build`);
  }
  const userDataDir = await mkdtemp(join(tmpdir(), 'clear-a11y-extension-profile-'));
  let context: BrowserContext | undefined;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${EXTENSION_DIST}`, `--load-extension=${EXTENSION_DIST}`],
    });
    const worker = await serviceWorkerOf(context);
    const id = new URL(worker.url()).host;
    const ctx = context;
    return {
      context: ctx,
      id,
      serviceWorker: () => serviceWorkerOf(ctx),
      async close() {
        await ctx.close().catch(() => undefined);
        await rm(userDataDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await context?.close().catch(() => undefined);
    await rm(userDataDir, { recursive: true, force: true });
    throw error;
  }
}

/** Serves fixtures/site on 127.0.0.1 (granted by the manifest's host_permissions). Each call gets its own port, so its own origin. */
export function serveFixtures(): Promise<StaticServer> {
  return startStaticServer({ root: fixturesSiteDir() });
}

/** Opens a fixture page in a new tab of the extension's browser. */
export async function openTab(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  return page;
}

/** The Chrome tab id of the tab showing `url`, asked of the service worker with chrome.tabs.query. */
export async function tabIdFor(sw: Worker, url: string, timeoutMs = 15_000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const id = await sw.evaluate(async (wanted: string) => {
      const tabs = await chrome.tabs.query({});
      return tabs.find((t) => t.url === wanted)?.id;
    }, url);
    if (typeof id === 'number') return id;
    if (Date.now() > deadline) throw new Error(`No tab found for ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/**
 * Opens the side panel's page as a normal tab, pinned to `tabId` with `?tabId=` (the side panel
 * itself cannot be opened from a test), and waits until it shows that tab.
 */
export async function openPanel(
  context: BrowserContext,
  id: string,
  tabId: number,
  tabUrl?: string,
): Promise<Page> {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/panel.html?tabId=${String(tabId)}`);
  await panel.getByRole('heading', { level: 1, name: 'Clear A11Y' }).waitFor();
  if (tabUrl !== undefined) await panel.getByText(tabUrl, { exact: true }).waitFor();
  return panel;
}

/** The scan live region (the "This page" card has its own role="status"; the details view has another). */
export function scanStatus(panel: Page): Locator {
  return panel.getByRole('region', { name: 'This page' }).getByRole('status');
}

/** Clicks "Scan this page" and waits for the summary ("Found N issues: ..."). Throws with the panel's error. */
export async function scanFromPanel(panel: Page, timeoutMs = SCAN_TIMEOUT): Promise<string> {
  await panel.getByRole('button', { name: 'Scan this page', exact: true }).click();
  const status = scanStatus(panel);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const text = ((await status.textContent()) ?? '').trim();
    if (
      (await status.getAttribute('class')) === 'error' ||
      text.includes('needs access to this site') ||
      text.includes('The extension restarted')
    )
      throw new Error(`The scan failed: ${text}`);
    if (text.startsWith('Found ')) return text;
    if (Date.now() > deadline)
      throw new Error(`The scan did not finish in time. Last status: "${text}"`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Number of violations in the panel's summary text. */
export function violationCount(summary: string): number {
  const match = /: (\d+) violations?,/.exec(summary);
  if (!match?.[1]) throw new Error(`Not a scan summary: "${summary}"`);
  return Number(match[1]);
}

/** Connects the panel to the bridge on `port` and pairs with `code`, the way a user would. */
export async function connectAndPair(panel: Page, port: number, code: string): Promise<void> {
  // Wait for the panel's first connection event, so it cannot overwrite the port typed below.
  await panel.getByText('Solo: checks run in this extension', { exact: true }).waitFor();
  await panel.getByLabel('Port', { exact: true }).fill(String(port));
  await panel.getByRole('button', { name: 'Connect', exact: true }).click();
  await panel.getByText('Local engine needs pairing', { exact: true }).waitFor({ timeout: 30_000 });
  await panel.getByLabel('Pairing code from your terminal', { exact: true }).fill(code);
  await panel.getByRole('button', { name: 'Pair', exact: true }).click();
  await panel.getByText(/^Local engine connected/).waitFor({ timeout: 30_000 });
}

/** The directory the bridge saved the Local scan's reports to, as the panel shows it. */
export async function savedToFromPanel(panel: Page): Promise<string> {
  const saved = panel
    .getByRole('region', { name: 'Results' })
    .getByText('Saved to')
    .locator('code')
    .first();
  await saved.waitFor();
  return ((await saved.textContent()) ?? '').trim();
}

/** Reads and validates the report.json the bridge wrote for a Local scan. */
export async function readSavedReport(savedTo: string): Promise<ScanResult> {
  const raw = JSON.parse(await readFile(join(savedTo, 'report.json'), 'utf8')) as unknown;
  return ScanResultSchema.parse(raw);
}
