import {
  launchBrowser,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { createScanner } from '@clear-a11y/runner';
import { startFixtureServer } from '@clear-a11y/test-utils';
import {
  OVERLAY_GLOBAL,
  OVERLAY_TAG,
  overlayConfig,
  reviewOverlay,
  type OverlayItem,
} from '../src/index.js';

/** An item with a focus path through real elements of keyboard/ok.html. */
const ITEM: OverlayItem = {
  findingId: 'dogfood',
  position: 3,
  total: 12,
  pending: 10,
  tier: 'needs-review',
  tierLabel: 'Needs review',
  criteria: '2.4.3 Focus Order (A)',
  rule: 'keyboard/focus-order-backward',
  message: 'Focus moves from "Last name" back to "First name" against the reading order.',
  question: 'Does this focus order keep the meaning and operation of the form?',
  selector: '#first-name',
  state: 'default',
  focusPath: [
    { index: 0, selector: 'nav a[href="#home"]' },
    { index: 1, selector: 'nav a[href="#pricing"]' },
    { index: 2, selector: '#last-name' },
    { index: 3, selector: '#first-name', backward: true },
    { index: 4, selector: '#country' },
  ],
};

async function showOverlay(page: Page, view: 'item' | 'manual') {
  await page.evaluate(reviewOverlay, overlayConfig('dogfood-token'));
  await page.evaluate(
    ([g, item]) =>
      (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(item),
    [OVERLAY_GLOBAL, ITEM] as const,
  );
  if (view === 'manual') {
    // A real (trusted) click, like a tester's.
    await page.locator(OVERLAY_TAG).getByRole('button', { name: 'New issue' }).click();
    await page.locator(`${OVERLAY_TAG} #cr-manual-h`).waitFor({ state: 'visible' });
  }
  // Leave focus on the page, as during a scan of the page itself.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
}

const describeAll = (list: readonly Finding[]) =>
  list.map((f) => `${f.tier} ${f.ruleId} ${f.target.selector} [${f.page.state}]: ${f.message}`);

/**
 * Practice what we test: the review overlay must not add findings to the page it sits on, and must
 * itself pass Clear A11Y. Every engine scans fixture pages with the overlay showing (item view
 * with a focus path, and the new-issue form) and the results must equal a scan without it.
 */
describe('review overlay dogfood (integration)', () => {
  let fixtures: StaticServer;
  let browser: BrowserSession;

  beforeAll(async () => {
    fixtures = await startFixtureServer();
    browser = await launchBrowser();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await fixtures?.close();
  });

  async function scanWith(url: string, view?: 'item' | 'manual'): Promise<Finding[]> {
    let prepared = 0;
    const scanner = await createScanner({
      session: browser,
      ...(view
        ? {
            prepare: async (page: Page) => {
              await showOverlay(page, view);
              prepared++;
            },
          }
        : {}),
    });
    try {
      const out = await scanner.scanUrl(url);
      expect(out.errors).toEqual([]);
      if (view) expect(prepared).toBeGreaterThan(0);
      return out.findings;
    } finally {
      await scanner.close();
    }
  }

  for (const view of ['item', 'manual'] as const) {
    it(`adds zero findings to a correct-pattern page (${view} view)`, async () => {
      const findings = await scanWith(fixtures.url('keyboard/ok.html'), view);
      expect(describeAll(findings)).toEqual([]);
    }, 240_000);
  }

  it('leaves the findings of a page with barriers unchanged', async () => {
    const url = fixtures.url('keyboard/skip-link-missing.html');
    const without = await scanWith(url);
    const withOverlay = await scanWith(url, 'item');
    expect(without.length).toBeGreaterThan(0);
    expect(describeAll(withOverlay)).toEqual(describeAll(without));
    expect(withOverlay.some((f) => f.target.selector.includes(OVERLAY_TAG))).toBe(false);
  }, 240_000);
});
