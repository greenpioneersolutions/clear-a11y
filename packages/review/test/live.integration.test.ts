import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  launchBrowser,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import type { ScanResult } from '@clear-a11y/core';
import { scan } from '@clear-a11y/runner';
import { startFixtureServer } from '@clear-a11y/test-utils';
import {
  buildMissedExport,
  buildQueue,
  BINDING_NAME,
  createSession,
  runLiveReview,
  sessionStats,
  type ReviewSession,
  writeMissedExport,
  writeSessionOutputs,
  type ShowEvent,
} from '../src/index.js';

const PAGES = [
  'keyboard/focus-order-backward.html', // likely (backward focus path) + 2 violations
  'keyboard/skip-link-missing.html', // needs-review
  'keyboard/focus-not-returned.html', // likely, in the dialog:open#share-dialog state
];

/** Set REVIEW_SCREENSHOTS=<dir> to save a screenshot of the overlay on every item (PR evidence). */
const SHOTS = process.env['REVIEW_SCREENSHOTS'];

const panel = (page: Page) => page.locator('clear-a11y-review aside.panel');

async function waitForStatus(page: Page, text: string) {
  await page.waitForFunction(
    (t) =>
      document
        .querySelector('clear-a11y-review')
        ?.shadowRoot?.querySelector('.status')
        ?.textContent?.includes(t as string),
    text,
    { timeout: 10_000 },
  );
}

/**
 * The live review flow, headless: overlay injection with addInitScript, messages through
 * exposeBinding, state replay, the route guard, verdicts by shortcut and button, a manual issue,
 * Previous, and resistance to forged page events.
 */
describe('live review (integration)', () => {
  let fixtures: StaticServer;
  let browser: BrowserSession;
  let result: ScanResult;

  beforeAll(async () => {
    fixtures = await startFixtureServer();
    browser = await launchBrowser();
    result = await scan({ targets: PAGES.map((p) => fixtures.url(p)), session: browser });
  }, 240_000);

  afterAll(async () => {
    await browser?.close();
    await fixtures?.close();
  });

  it('reviews every finding on the live page and saves after each action', async () => {
    const session = createSession({ result, reportPath: 'report.json', tester: 'Demo Tester' });
    expect(session.findings.length).toBeGreaterThanOrEqual(5);
    const saves: ReviewSession[] = [];
    const shown: string[] = [];
    const problems: unknown[] = [];
    let wentBack = false;
    if (SHOTS) await mkdir(SHOTS, { recursive: true });

    const onShow = async ({ item, position, page }: ShowEvent) => {
      const f = item.finding;
      const label = `${f.page.url.split('/').pop()} ${f.target.selector}`;
      shown.push(label);
      try {
        await panel(page).waitFor({ state: 'visible' });
        const title = await page.locator('clear-a11y-review #cr-title').textContent();
        expect(title).toBe(`Item ${position} of ${session.findings.length}`);
        expect(await panel(page).textContent()).toContain(f.message);
        if (SHOTS) {
          await page.screenshot({
            path: join(
              SHOTS,
              `${String(shown.length).padStart(2, '0')}-${f.ruleId.replace('/', '-')}.png`,
            ),
          });
        }
        // The review closes the page right after the last verdict, possibly before key-up.
        const kb = {
          press: (key: string) =>
            page.keyboard.press(key).catch((err: unknown) => {
              if (!page.isClosed()) throw err;
            }),
        };
        if (f.ruleId === 'keyboard/skip-link-missing') {
          // Highlight drawn around the element, question shown.
          expect(await page.locator('clear-a11y-review .hl').isVisible()).toBe(true);
          expect(await panel(page).textContent()).toContain('Question:');
          // Forged events from page scripts are ignored: a synthetic click, a wrong token.
          await page.evaluate((name) => {
            const root = document.querySelector('clear-a11y-review')?.shadowRoot;
            (root?.querySelector('[data-act=confirmed]') as HTMLElement | null)?.click();
            const w = window as unknown as Record<string, (...a: unknown[]) => unknown>;
            void w[name]?.('forged-token', { type: 'finish' });
          }, BINDING_NAME);
          // A new issue on the focused element: focus a page link, Alt+Shift+M, pick SC, note.
          await page.locator('#site-header a').first().focus();
          await kb.press('Alt+Shift+KeyM');
          await page.locator('clear-a11y-review #cr-sc').selectOption('2.4.4');
          await page
            .locator('clear-a11y-review #cr-mnote')
            .fill('The site name link does not say it goes to the home page.');
          if (SHOTS) await page.screenshot({ path: join(SHOTS, '01b-new-issue-form.png') });
          await page
            .locator('clear-a11y-review')
            .getByRole('button', { name: 'Save issue' })
            .click();
          await waitForStatus(page, 'Saved a new issue');
          await kb.press('Alt+Shift+KeyA');
        } else if (f.ruleId === 'keyboard/focus-order-backward') {
          // The focus path is drawn with numbered stops.
          const stops = f.evidence.focusPath?.length ?? 0;
          expect(stops).toBeGreaterThan(1);
          // Drawn on the next animation frame after the item appears.
          await expect.poll(() => page.locator('clear-a11y-review .stop').count()).toBe(stops);
          expect(await panel(page).textContent()).toContain('focus jumps backward');
          // Plain D works while focus is in the panel (not while typing in the note).
          await page
            .locator('clear-a11y-review #cr-note')
            .fill('Intended: matches the visual columns.');
          await page.locator('clear-a11y-review').getByRole('button', { name: 'Skip' }).focus();
          await kb.press('d');
        } else if (f.target.selector === '#country-field' && !item.verdict) {
          await kb.press('Alt+Shift+KeyS');
        } else if (f.target.selector === '#last-name-field' && !wentBack) {
          wentBack = true;
          await kb.press('Alt+Shift+KeyB'); // back to the skipped item
        } else if (f.target.selector === '#country-field') {
          expect(await panel(page).textContent()).toContain('Your earlier verdict: Skipped');
          await kb.press('Alt+Shift+KeyA');
        } else if (f.page.state === 'dialog:open#share-dialog') {
          // The state was replayed: the dialog is open.
          expect(await page.locator('#share-dialog').isVisible()).toBe(true);
          // The route guard is on: no posts leave the page.
          const posted = await page.evaluate(() =>
            fetch(location.href, { method: 'POST', body: 'x' }).then(
              () => 'sent',
              () => 'blocked',
            ),
          );
          expect(posted).toBe('blocked');
          await kb.press('Alt+Shift+KeyA');
        } else {
          await kb.press('Alt+Shift+KeyA');
        }
      } catch (err) {
        problems.push(err);
        await page.close().catch(() => undefined); // end the review instead of hanging
      }
    };

    const out = await runLiveReview({
      session,
      save: async (s) => void saves.push(s),
      browser,
      headless: true,
      onShow,
    });
    expect(problems).toEqual([]);
    expect(out.reason).toBe('complete');
    if (SHOTS) {
      await writeSessionOutputs(join(SHOTS, 'session'), out.session, {
        name: 'clear-a11y',
        version: 'demo',
      });
    }

    const s = out.session;
    const by = (sel: string) => s.findings.find((f) => f.target.selector === sel)?.id ?? 'missing';
    // Shown in queue order (other engines may add findings to these pages), with the one scripted
    // step back: from #last-name-field to the skipped #country-field and forward again.
    const label = (f: { page: { url: string }; target: { selector: string } }) =>
      `${f.page.url.split('/').pop()} ${f.target.selector}`;
    const order = buildQueue(session).map((i) => label(i.finding));
    const back = order.indexOf('focus-order-backward.html #last-name-field');
    expect(back).toBeGreaterThan(0);
    expect(order[back - 1]).toBe('focus-order-backward.html #country-field');
    expect(shown).toEqual([
      ...order.slice(0, back + 1),
      'focus-order-backward.html #country-field',
      ...order.slice(back),
    ]);
    // A page with a needs-review finding comes first.
    const firstPage = buildQueue(session)[0]?.finding.page.url;
    expect(
      session.findings.some((f) => f.page.url === firstPage && f.tier === 'needs-review'),
    ).toBe(true);
    expect(s.verdicts[by('#site-header')]?.verdict).toBe('confirmed');
    expect(s.verdicts[by('#last-name')]).toMatchObject({
      verdict: 'rejected',
      note: 'Intended: matches the visual columns.',
    });
    expect(s.verdicts[by('#country-field')]?.verdict).toBe('confirmed');
    expect(s.verdicts[by('#share-dialog')]?.verdict).toBe('confirmed');
    for (const v of Object.values(s.verdicts)) expect(v.timeSpentMs).toBeGreaterThan(0);
    // Every finding is still there, with its tier.
    expect(s.findings).toEqual(session.findings);

    expect(s.manual).toHaveLength(1);
    expect(s.manual[0]).toMatchObject({
      engine: 'human',
      ruleId: 'human/manual',
      wcag: ['2.4.4'],
      message: 'The site name link does not say it goes to the home page.',
      page: { url: fixtures.url('keyboard/skip-link-missing.html') },
    });
    expect(s.manual[0]?.target.selector).toMatch(/a/);

    // The logged issue exports as a fixture draft that renders the same link, sanitized.
    const exp = buildMissedExport(s);
    if (SHOTS) await writeMissedExport(join(SHOTS, 'missed'), exp);
    const draft = exp.drafts[0];
    expect(exp.drafts).toHaveLength(1);
    expect(draft?.fromSnapshot).toBe(true);
    expect(draft?.expected.issues[0]).toMatchObject({ wcag: ['2.4.4'], selector: '#missed-issue' });
    expect(draft?.html).not.toContain('Trail Shop');
    expect(draft?.html).not.toContain(fixtures.url(''));
    const opened = await browser.newPage({ name: 'desktop', width: 1280, height: 800 });
    try {
      const looks = (sel: string) =>
        opened.page.locator(sel).evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            tag: el.localName,
            inBanner: el.closest('header') !== null,
            color: cs.color,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            text: (el.textContent ?? '').trim().length,
          };
        });
      await opened.page.goto(fixtures.url('keyboard/skip-link-missing.html'));
      const original = await looks('#site-header a >> nth=0');
      await opened.page.setContent(draft?.html ?? '');
      expect(await opened.page.locator('#missed-issue').isVisible()).toBe(true);
      expect(await looks('#missed-issue')).toEqual(original);
      expect(await opened.page.locator('script').count()).toBe(0);
    } finally {
      await opened.close();
    }

    expect(s.runs).toHaveLength(1);
    expect(sessionStats(s)).toMatchObject({
      pending: 0,
      confirmed: s.findings.length - 1,
      rejected: 1,
      manual: 1,
    });
    expect(saves.length).toBeGreaterThan(8);
    expect(saves.at(-1)).toEqual(s);
  }, 240_000);

  it('resumes at the first item without a verdict and stops when the window closes', async () => {
    const session = createSession({ result, reportPath: 'report.json', tester: 'Demo Tester' });
    const shown: string[] = [];
    const first = await runLiveReview({
      session,
      save: async () => undefined,
      browser,
      onShow: async ({ item, page }) => {
        shown.push(item.finding.target.selector);
        if (shown.length === 1) await page.keyboard.press('Alt+Shift+KeyA');
        else await page.close();
      },
    });
    expect(first.reason).toBe('closed');
    expect(Object.keys(first.session.verdicts)).toHaveLength(1);
    expect(first.session.cursor).toBe(
      first.session.findings.find((f) => f.target.selector === shown[1])?.id,
    );

    const again: string[] = [];
    const second = await runLiveReview({
      session: first.session,
      save: async () => undefined,
      browser,
      onShow: async ({ item, page }) => {
        again.push(item.finding.target.selector);
        await page.locator('clear-a11y-review').getByRole('button', { name: 'Finish' }).click();
      },
    });
    expect(again).toEqual([shown[1]]);
    expect(second.reason).toBe('finished');
    expect(second.session.runs).toHaveLength(2);
  }, 120_000);
});
