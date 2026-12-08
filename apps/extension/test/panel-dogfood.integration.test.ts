import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser, type BrowserSession } from '@clear-a11y/browser';
import type { Finding, ScanResult } from '@clear-a11y/core';
import { explainRule } from '@clear-a11y/knowledge/browser';
import { scan } from '@clear-a11y/runner';
import { startStaticServer, type StaticServer } from '@clear-a11y/test-utils';
import { build } from 'esbuild';
import type { Page } from 'playwright';
import type { PanelStates } from './support/panel-worker.js';
import { EXTENSION_DIST, serveFixtures } from './support/extension.js';

// A real scan of this fixture fills the results: violations and a likely finding with a focus path
// (fixtures/expected/keyboard/focus-order-backward.json).
const FIXTURE = 'keyboard/focus-order-backward.html';
const FOCUS_RULE = 'keyboard/focus-order-backward';
const SCREENSHOT_DIR = join(import.meta.dirname, '..', 'test-output', 'panel-dogfood');

/**
 * Widths the panel must fit without scrolling sideways: 320 CSS px (WCAG 1.4.10 reflow), and 160
 * CSS px, a 320px-wide side panel at 200% zoom.
 */
const WIDTHS = [320, 160];

/** Bundles the service worker stand-in into one script the page runs before the panel loads. */
async function workerScript(): Promise<string> {
  const out = await build({
    entryPoints: [join(import.meta.dirname, 'support', 'panel-worker.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome125',
    write: false,
    logLevel: 'silent',
  });
  return out.outputFiles[0]?.text ?? '';
}

/** Waits until the stand-in has delivered the state's messages and the panel has rendered them. */
async function panelReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as { __clearA11yPanelReady?: boolean }).__clearA11yPanelReady,
  );
}

function describeFinding(f: Finding): string {
  return `${f.tier} ${f.ruleId} [${f.wcag.join(',')}] ${f.page.url.split('?')[1]} (${f.page.state}, ${f.page.viewport}) ${f.target.selector}: ${f.message}`;
}

/**
 * Practice what we test (AGENTS.md principle 7): every state of the extension's side panel must pass
 * a full Clear A11Y scan, every engine, with zero `violation` findings. The interactive engines
 * reload the page, which loses a real panel's state, so this serves the BUILT panel as a web page
 * with a stand-in service worker (support/panel-worker.ts) that replays each state on every load.
 * The extension-loaded scan of the real panel, read-only engines only, is dogfood.integration.test.ts.
 */
describe('extension panel dogfood, every engine (integration)', () => {
  let fixtures: StaticServer;
  let panel: StaticServer;
  let session: BrowserSession;
  let withWorker: BrowserSession;
  let initScripts: string[];
  let result: ScanResult;

  const stateNames = ['empty', 'pair', 'results', 'detail'] as const;

  beforeAll(async () => {
    if (!existsSync(join(EXTENSION_DIST, 'panel.html'))) {
      throw new Error(`No built panel in ${EXTENSION_DIST}. Run: pnpm nx run extension:build`);
    }
    fixtures = await serveFixtures();
    panel = await startStaticServer({ root: EXTENSION_DIST });

    // Real results, from the engines a Local scan with interactive checks runs on this page.
    const page = fixtures.url(FIXTURE);
    result = await scan({ targets: [page], only: ['static', 'keyboard', 'visual'] });
    const focusFinding = result.findings.find((f) => f.ruleId === FOCUS_RULE);
    if (!focusFinding) throw new Error(`The scan of ${FIXTURE} found no ${FOCUS_RULE}`);

    const tab = { id: 7, url: page, title: 'Shipping form' };
    const solo = { type: 'connection', connection: 'off', mode: 'solo', port: 7341 } as const;
    const ready = {
      type: 'connection',
      connection: 'ready',
      mode: 'local',
      port: 7341,
      bridgeVersion: '0.1.0',
    } as const;
    const results = [
      { type: 'tab', tab, interactiveAllowed: true },
      ready,
      { type: 'scan-started' },
      {
        type: 'scan-result',
        tabId: tab.id,
        result,
        // Only its presence shows "Download report (HTML)"; the panel never renders it.
        html: '<!doctype html><title>Clear A11Y report</title>',
        savedTo: '/Users/you/shop/.clear-a11y/scans/2026-12-07T10-00-00Z/result.json',
      },
    ] as const;
    const states: PanelStates = {
      empty: [{ type: 'tab', tab, interactiveAllowed: false }, solo],
      pair: [
        { type: 'tab', tab, interactiveAllowed: false },
        { ...ready, connection: 'pair-required' },
        {
          type: 'pair-result',
          ok: false,
          message: 'That code is not right. Check the code in your terminal.',
        },
      ],
      results: [...results],
      detail: [...results, { type: 'select', id: focusFinding.id }],
    };

    initScripts = [
      `window.__clearA11yPanelStates = ${JSON.stringify(states)};`,
      await workerScript(),
    ];
    session = await launchBrowser();
    // The runner opens its own pages: give each one the stand-in before the panel loads.
    withWorker = {
      browser: session.browser,
      async newPage(viewport) {
        const opened = await session.newPage(viewport);
        for (const content of initScripts) await opened.context.addInitScript({ content });
        return opened;
      },
      close: async () => undefined,
    };
  }, 240_000);

  afterAll(async () => {
    await session?.close();
    await panel?.close();
    await fixtures?.close();
  });

  const url = (state: string) => panel.url(`panel.html?state=${state}`);

  it('the sample results have violations, a likely finding and a focus path', () => {
    const tiers = new Set(result.findings.map((f) => f.tier));
    expect(tiers).toContain('violation');
    expect(tiers).toContain('likely');
    expect(result.findings.some((f) => (f.evidence.focusPath?.length ?? 0) > 0)).toBe(true);
  });

  it('renders each state, and fits 320 and 160 CSS px without scrolling sideways', async () => {
    await mkdir(SCREENSHOT_DIR, { recursive: true });
    const focusTitle = explainRule(FOCUS_RULE)?.title ?? FOCUS_RULE;
    for (const width of [480, ...WIDTHS]) {
      const context = await session.browser.newContext({ viewport: { width, height: 800 } });
      for (const content of initScripts) await context.addInitScript({ content });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const state of stateNames) {
        await page.goto(url(state));
        await panelReady(page);
        const marker = {
          empty: page.getByText('Solo: checks run in this extension'),
          pair: page.getByRole('alert').getByText('That code is not right'),
          results: page.getByRole('group', { name: 'Show' }),
          detail: page.getByRole('heading', { level: 3, name: focusTitle }),
        }[state];
        await marker.waitFor();
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth, `${state} at ${width}px scrolls sideways`).toBeLessThanOrEqual(width);
        if (state === 'results') {
          // The tier filter labels don't wrap inside (white-space: nowrap); each must still fit.
          const overflowing = await page.$$eval('.radio', (labels) =>
            labels
              .filter((l) => l.getBoundingClientRect().right > document.documentElement.clientWidth)
              .map((l) => l.textContent?.trim()),
          );
          expect(overflowing, `tier filter labels past the edge at ${width}px`).toEqual([]);
        }
        await page.screenshot({
          path: join(SCREENSHOT_DIR, `${state}-${width}.png`),
          fullPage: true,
        });
      }
      expect(errors).toEqual([]);
      await context.close();
    }
  }, 120_000);

  it('passes a full Clear A11Y scan in every state: zero violations', async () => {
    const all: Finding[] = [];
    // Debug aids: DOGFOOD_STATES=pair,detail and DOGFOOD_ONLY=at,visual narrow the run.
    const pick = process.env['DOGFOOD_STATES']?.split(',');
    const only = process.env['DOGFOOD_ONLY']?.split(',');
    for (const state of stateNames.filter((s) => !pick || pick.includes(s))) {
      const scanned = await scan({
        targets: [url(state)],
        session: withWorker,
        prepare: panelReady,
        ...(only ? { only } : {}),
      });
      expect(scanned.pages[0]?.error, state).toBeUndefined();
      all.push(...scanned.findings);
    }
    const lines = all.map(describeFinding);
    if (lines.length > 0) console.log(`Dogfood findings for the panel:\n${lines.join('\n')}`);
    expect(lines.filter((l) => l.startsWith('violation'))).toEqual([]);
  }, 600_000);
});
