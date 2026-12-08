import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pairing, startBridge, type Bridge } from '@clear-a11y/bridge';
import type { StaticServer } from '@clear-a11y/test-utils';
import type { Page } from 'playwright';
import {
  connectAndPair,
  launchWithExtension,
  LOCAL_TEST_CONFIG,
  openPanel,
  openTab,
  readSavedReport,
  savedToFromPanel,
  scanFromPanel,
  serveFixtures,
  tabIdFor,
  type LaunchedExtension,
} from './support/extension.js';

// fixtures/expected/retest/before.json: engine-keyboard finds the click-only controls
// (keyboard/click-not-focusable, no states needed) and engine-static finds the unlabeled #email
// (static/label).
const FIXTURE = 'retest/before.html';
const KEYBOARD_RULE = 'keyboard/click-not-focusable';
const STATIC_RULE = 'static/label';

interface DomSnapshot {
  url: string;
  /** The whole document: engines that run in place must not add, remove or change any node. */
  html: string;
  overlays: number;
}

function snapshot(page: Page): Promise<DomSnapshot> {
  return page.evaluate(() => ({
    url: location.href,
    html: document.documentElement.outerHTML,
    overlays: document.querySelectorAll('[data-clear-a11y-overlay]').length,
  }));
}

/**
 * Local mode: the built extension paired with a bridge running in this test process. The bridge
 * scans the user's tab through the extension's debugger relay; interactive engines run in a
 * separate browser with a copy of the tab's session, only after the per-origin opt-in.
 */
describe('extension Local mode (integration)', () => {
  let ext: LaunchedExtension;
  let bridge: Bridge;
  let outDir: string;
  // Two servers: two origins, so the second tab has no interactive opt-in.
  let fixtures: StaticServer;
  let otherOrigin: StaticServer;
  let page: Page;
  let panel: Page;
  let url: string;

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'clear-a11y-extension-reports-'));
    fixtures = await serveFixtures();
    otherOrigin = await serveFixtures();
    ext = await launchWithExtension();
    bridge = await startBridge({
      port: 0,
      pairing: new Pairing({ code: 'TESTCODE' }),
      extensionIds: [ext.id],
      outDir,
      config: LOCAL_TEST_CONFIG,
      // Warnings and errors only, so a scan that stalls or fails in CI says where (passing runs stay quiet).
      log: {
        debug: () => undefined,
        info: () => undefined,
        warn: (message, data) => console.warn('[bridge]', message, data ?? ''),
        error: (message, data) => console.error('[bridge]', message, data ?? ''),
      },
    });
    url = fixtures.url(FIXTURE);
    page = await openTab(ext.context, url);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    panel = await openPanel(ext.context, ext.id, tabId, url);
  });

  afterAll(async () => {
    await ext?.close();
    await bridge?.close();
    await otherOrigin?.close();
    await fixtures?.close();
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  it('connects and pairs with the code from the terminal', async () => {
    // The bridge prints the code as TEST-CODE; the dash is optional when typing it.
    expect(bridge.pairing.displayCode).toBe('TEST-CODE');
    await connectAndPair(panel, bridge.port, 'TEST-CODE');
    await panel.getByText(/^Local engine connected/).waitFor();
  });

  it('runs static and, after the opt-in, keyboard checks without touching the tab', async () => {
    const before = await snapshot(page);
    const pagesBefore = ext.context.pages().length;
    let navigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations++;
    });

    const interactive = panel.getByRole('checkbox', { name: 'Interactive checks on this site' });
    await interactive.waitFor();
    expect(await interactive.isChecked()).toBe(false);
    await interactive.click();
    // The opt-in round-trips through the service worker before the box shows it.
    await expect.poll(() => interactive.isChecked(), { timeout: 15_000 }).toBe(true);

    await scanFromPanel(panel);

    const savedTo = await savedToFromPanel(panel);
    expect(savedTo.startsWith(outDir)).toBe(true);
    const result = await readSavedReport(savedTo);
    expect(result.tool.name).toBe('clear-a11y');
    const engines = new Set(result.findings.map((f) => f.engine));
    expect(engines.has('engine-static')).toBe(true);
    expect(engines.has('engine-keyboard')).toBe(true);
    expect(
      result.findings.some((f) => f.ruleId === KEYBOARD_RULE && f.engine === 'engine-keyboard'),
    ).toBe(true);
    expect(
      result.findings.some((f) => f.ruleId === STATIC_RULE && f.engine === 'engine-static'),
    ).toBe(true);

    // The live tab was only read: same URL, same document, no overlay, no navigation, and the
    // interactive engines ran in their own browser, not in new tabs of this one.
    const after = await snapshot(page);
    expect(after).toEqual(before);
    expect(page.url()).toBe(url);
    expect(navigations).toBe(0);
    expect(ext.context.pages().length).toBe(pagesBefore);
  });

  it('runs no interactive engines on a tab whose site has no opt-in', async () => {
    const otherUrl = otherOrigin.url(FIXTURE);
    await openTab(ext.context, otherUrl);
    const tabId = await tabIdFor(await ext.serviceWorker(), otherUrl);
    const otherPanel = await openPanel(ext.context, ext.id, tabId, otherUrl);
    // Already paired: the service worker's bridge connection is shared by every panel.
    await otherPanel.getByText(/^Local engine connected/).waitFor({ timeout: 30_000 });
    const interactive = otherPanel.getByRole('checkbox', {
      name: 'Interactive checks on this site',
    });
    await interactive.waitFor();
    expect(await interactive.isChecked()).toBe(false);

    await scanFromPanel(otherPanel);

    const savedTo = await savedToFromPanel(otherPanel);
    expect(savedTo.startsWith(outDir)).toBe(true);
    const result = await readSavedReport(savedTo);
    expect(result.targets).toEqual([otherUrl]);
    expect(result.findings.some((f) => f.engine === 'engine-static')).toBe(true);
    expect(result.findings.filter((f) => f.engine === 'engine-keyboard')).toEqual([]);
  });
});
