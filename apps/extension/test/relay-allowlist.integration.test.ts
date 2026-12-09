import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pairing, startBridge, type Bridge } from '@clear-a11y/bridge';
import type { StaticServer } from '@clear-a11y/test-utils';
import {
  connectAndPair,
  launchWithExtension,
  openPanel,
  openTab,
  readSavedReport,
  savedToFromPanel,
  scanFromPanel,
  serveFixtures,
  tabIdFor,
  type LaunchedExtension,
} from './support/extension.js';

// Images with alt text: the AI alt-text judges take element screenshots of them on the live tab,
// the widest use of the relay (DOM.scrollIntoViewIfNeeded, Page.captureScreenshot, ...).
const FIXTURE = 'ai/image-set-ok.html';

/**
 * The relay forwards only allow-listed CDP methods (RELAY_CDP_METHODS, ADR 0027). The engines that
 * run in place on the user's tab (static, and AI judges with a provider) must still work through it.
 * When a Playwright upgrade starts sending a new method, this test fails with
 * "Not available through the Clear A11Y extension relay: <method>".
 *
 * Voice is off: it opens its own CDP session, which needs Target.attachToBrowserTarget, and
 * chrome.debugger refuses that ("Not allowed") with or without the allow-list, so voice has never run
 * in Local mode. Turn it on here when the relay supports it.
 */
describe('relay allow-list (integration)', () => {
  let ext: LaunchedExtension;
  let bridge: Bridge;
  let outDir: string;
  let fixtures: StaticServer;
  const warnings: string[] = [];

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'clear-a11y-extension-allowlist-'));
    fixtures = await serveFixtures();
    ext = await launchWithExtension();
    bridge = await startBridge({
      port: 0,
      pairing: new Pairing({ code: 'TESTCODE' }),
      extensionIds: [ext.id],
      outDir,
      config: {
        engines: {
          static: true,
          voice: false,
          keyboard: false,
          states: false,
          visual: false,
          at: false,
          widgets: false,
          pdf: false,
        },
        // The mock provider answers from recorded responses; nothing leaves the machine.
        ai: { provider: 'mock' },
      },
      log: {
        debug: () => undefined,
        info: () => undefined,
        warn: (message, data) => {
          warnings.push(`${message} ${JSON.stringify(data ?? {})}`);
          console.warn('[bridge]', message, data ?? '');
        },
        error: (message, data) => console.error('[bridge]', message, data ?? ''),
      },
    });
  });

  afterAll(async () => {
    await ext?.close();
    await bridge?.close();
    await fixtures?.close();
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  it('runs static and AI judges on the live tab through the allow-listed relay', async () => {
    const url = fixtures.url(FIXTURE);
    await openTab(ext.context, url);
    const tabId = await tabIdFor(await ext.serviceWorker(), url);
    const panel = await openPanel(ext.context, ext.id, tabId, url);
    await connectAndPair(panel, bridge.port, 'TEST-CODE');

    await scanFromPanel(panel);

    const result = await readSavedReport(await savedToFromPanel(panel));
    expect(result.errors).toEqual([]);
    const engines = new Set(result.findings.map((f) => f.engine));
    expect(
      [...engines].some((e) => e.startsWith('ai-')),
      [...engines].join(', '),
    ).toBe(true);
    expect(warnings.filter((w) => w.includes('Not available through'))).toEqual([]);
  });
});
