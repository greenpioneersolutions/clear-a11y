import {
  launchBrowser,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStaticServer } from '@clear-a11y/browser';
import { createScanner, scan } from '@clear-a11y/runner';
import { startFixtureServer } from '@clear-a11y/test-utils';
import {
  addManualFinding,
  applyVerdict,
  createManualFinding,
  createSession,
  recordRun,
  writeSessionOutputs,
  OVERLAY_GLOBAL,
  OVERLAY_TAG,
  overlayConfig,
  reviewOverlay,
  type OverlayItem,
} from '../src/index.js';

/** An item with a focus path through the elements of `blank.html`. */
const ITEM: OverlayItem = {
  findingId: 'dogfood',
  position: 3,
  total: 12,
  pending: 10,
  tier: 'needs-review',
  tierLabel: 'Needs review',
  criteria: '2.4.3 Focus Order (A)',
  rule: 'keyboard/focus-order-backward',
  message: 'Focus moves from the paragraph back to the heading against the reading order.',
  question: 'Does this focus order keep the meaning and operation of the page?',
  selector: 'h1',
  state: 'default',
  focusPath: [
    { index: 0, selector: 'p' },
    { index: 1, selector: 'h1', backward: true },
    { index: 2, selector: 'main' },
  ],
};

/** The same item as the representative of a repeated problem, after an earlier group verdict. */
const GROUP_ITEM: OverlayItem = {
  ...ITEM,
  notice: 'Agreed for 22 other instances of this problem.',
  group: {
    instances: 23,
    pages: 9,
    role: 'representative',
    modes: ['all', 'spot-check', 'one-by-one'],
    mode: 'spot-check',
  },
};

type View = 'item' | 'manual' | 'group';

async function showOverlay(page: Page, view: View) {
  await page.evaluate(reviewOverlay, overlayConfig('dogfood-token'));
  await page.evaluate(
    ([g, item]) =>
      (window as unknown as Record<string, { show(i: unknown): void }>)[g as string]?.show(item),
    [OVERLAY_GLOBAL, view === 'group' ? GROUP_ITEM : ITEM] as const,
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

const isOverlay = (f: Finding) => f.target.selector.includes(OVERLAY_TAG);

/**
 * Practice what we test, in two parts.
 *
 * 1. The overlay itself passes Clear A11Y with zero findings of any tier: every engine scans
 *    `blank.html` (a page that has no findings of its own) with the overlay showing, in the item
 *    view with a focus path, in the new-issue form, and for a repeated problem (group count,
 *    the "apply your verdict to" radio group and the notice about the last group verdict).
 * 2. The overlay doesn't change the results being judged: on real fixture pages, the page's own
 *    findings with the overlay showing equal the findings without it.
 *
 * Part 1 uses a page with nothing under the panel on purpose. axe-core decides a text's background
 * from the stack of elements under each line of text. For text in a fixed layer, that stack also
 * holds whatever page content happens to sit underneath, so on a busy page axe can return
 * "partially overlaps other elements" (a needs-review contrast item) for overlay text depending on
 * fonts, window size and where the page's boxes fall. That is a property of the measurement, not of
 * the overlay's colours, which part 1 checks with nothing in the way.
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

  async function scanWith(url: string, view?: View): Promise<Finding[]> {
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

  it('the page used for the overlay check has no findings of its own', async () => {
    expect(describeAll(await scanWith(fixtures.url('blank.html')))).toEqual([]);
  }, 240_000);

  for (const view of ['item', 'manual', 'group'] as const) {
    it(`the overlay passes every engine with zero findings (${view} view)`, async () => {
      const findings = await scanWith(fixtures.url('blank.html'), view);
      expect(describeAll(findings)).toEqual([]);
    }, 240_000);
  }

  for (const path of ['keyboard/ok.html', 'keyboard/skip-link-missing.html']) {
    it(`leaves the page's own findings unchanged (${path})`, async () => {
      const url = fixtures.url(path);
      const without = await scanWith(url);
      const withOverlay = await scanWith(url, 'item');
      expect(without.some(isOverlay)).toBe(false);
      expect(describeAll(withOverlay.filter((f) => !isOverlay(f)))).toEqual(describeAll(without));
    }, 240_000);
  }

  it('writes an audit report that passes a full Clear A11Y scan', async () => {
    const pages = ['keyboard/skip-link-missing.html', 'keyboard/focus-order-backward.html'];
    const result = await scan({ targets: pages.map((p) => fixtures.url(p)), session: browser });
    let session = createSession({ result, reportPath: 'report.json', tester: 'Demo Tester' });
    const [first, second, third] = session.findings;
    if (first)
      session = applyVerdict(session, {
        findingId: first.id,
        verdict: 'confirmed',
        note: 'Confirmed with a keyboard.',
        timeSpentMs: 9000,
      });
    if (second)
      session = applyVerdict(session, {
        findingId: second.id,
        verdict: 'rejected',
        timeSpentMs: 12000,
      });
    if (third)
      session = applyVerdict(session, {
        findingId: third.id,
        verdict: 'skipped',
        timeSpentMs: 3000,
      });
    session = addManualFinding(
      session,
      createManualFinding({
        page: { url: fixtures.url(pages[0] as string), state: 'default', viewport: 'desktop' },
        selector: '#site-header a',
        sc: '2.4.4',
        note: 'The link text "More" does not say where it goes.',
        tester: 'Demo Tester',
      }),
    );
    session = recordRun(session, new Date(Date.now() - 60_000), new Date());
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-audit-'));
    const out = await writeSessionOutputs(dir, session, { name: 'clear-a11y', version: '0.1.0' });
    expect(await readFile(out.auditHtml, 'utf-8')).toContain('Issues logged by the tester');
    const server = await startStaticServer({ root: dir });
    try {
      const audit = await scan({ targets: [server.url('audit.html')], session: browser });
      expect(audit.errors).toEqual([]);
      expect(describeAll(audit.findings)).toEqual([]);
    } finally {
      await server.close();
    }
  }, 240_000);
});
