import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
import { instanceKey } from '@clear-a11y/core';
import { finding, scanResult } from './data.js';
import {
  buildMissedExport,
  buildQueue,
  BINDING_NAME,
  carryVerdicts,
  createSession,
  decideItem,
  parseSampleFile,
  runLiveReview,
  sampleCoverage,
  sessionStats,
  type ReviewSession,
  writeMissedExport,
  writeSessionOutputs,
  type ShowEvent,
  type ShowPageEvent,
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
          // A new issue on the focused element, reached with the keyboard (its focus path is saved
          // as evidence, #182): from the first nav link, Shift+Tab back to the site name link.
          // Then Alt+Shift+M, pick SC, note.
          await page.locator('#site-nav a').first().focus();
          await kb.press('Shift+Tab');
          expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Trail Shop');
          // Read the focused link with the virtual screen reader (#398), from the page with
          // Alt+Shift+R: the reading shows in the panel and focus stays on the link.
          await kb.press('Alt+Shift+KeyR');
          await page.waitForFunction(
            () =>
              document
                .querySelector('clear-a11y-review')
                ?.shadowRoot?.querySelector('.read-lines')
                ?.textContent?.includes('This element: link, Trail Shop'),
            undefined,
            { timeout: 20_000 },
          );
          await waitForStatus(page, 'the element and the items just before and after it');
          expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Trail Shop');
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
      // This flow judges each finding on its own; group verdicts have their own test below.
      groups: false,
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
    // The page-title table (#203): each scanned page's title, replaced by what the live page
    // showed for every page the review opened.
    for (const p of PAGES) {
      const rows = (s.titles ?? []).filter((r) => r.url === fixtures.url(p));
      expect(
        rows.some((r) => r.source === 'review'),
        p,
      ).toBe(true);
    }
    const by = (sel: string) => s.findings.find((f) => f.target.selector === sel)?.id ?? 'missing';
    // Shown in queue order (other engines may add findings to these pages), with the one scripted
    // step back: from #last-name-field to the skipped #country-field and forward again.
    const label = (f: { page: { url: string }; target: { selector: string } }) =>
      `${f.page.url.split('/').pop()} ${f.target.selector}`;
    const order = buildQueue(session, { groups: false }).map((i) => label(i.finding));
    const back = order.indexOf('focus-order-backward.html #last-name-field');
    expect(back).toBeGreaterThan(0);
    expect(order[back - 1]).toBe('focus-order-backward.html #country-field');
    expect(shown).toEqual([
      ...order.slice(0, back + 1),
      'focus-order-backward.html #country-field',
      ...order.slice(back),
    ]);
    // A page with a needs-review finding comes first.
    const firstPage = buildQueue(session, { groups: false })[0]?.finding.page.url;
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

    // Evidence captured with the logged issue (#182): the element crop and the visible page as
    // data URIs, the keyboard path ending at the element, and its accessibility-tree snippet.
    const logged = s.manual[0]?.evidence;
    expect(logged?.screenshot).toMatch(/^data:image\/png;base64,/);
    expect(logged?.data?.['viewportScreenshot']).toMatch(/^data:image\/(png|jpeg);base64,/);
    expect(logged?.focusPath?.map((stop) => stop.name)).toEqual(['Shoes', 'Trail Shop']);
    expect(logged?.focusPath?.at(-1)?.selector).toBe(s.manual[0]?.target.selector);
    expect(logged?.axTree).toContain('link "Trail Shop"');
    // What the virtual screen reader says for the link and the items around it, one stop a line.
    expect(logged?.announcement).toContain('This element: link, Trail Shop');
    expect(
      logged?.announcement?.split('\n').every((l) => /^(Before|This element|After): /.test(l)),
    ).toBe(true);
    // It lands in audit.json and audit.html, in the session folder.
    const outDir = await mkdtemp(join(tmpdir(), 'clear-a11y-review-evidence-'));
    const written = await writeSessionOutputs(outDir, s, { name: 'clear-a11y', version: 'test' });
    const audit = JSON.parse(await readFile(written.auditJson, 'utf-8')) as {
      manual: { evidence: typeof logged }[];
    };
    expect(audit.manual[0]?.evidence).toEqual(logged);
    const auditHtml = await readFile(written.auditHtml, 'utf-8');
    expect(auditHtml).toContain('<img class="shot" src="data:image/png;base64,');
    expect(auditHtml).toContain('<dt>Keyboard path</dt>');
    expect(auditHtml).toContain('<pre class="ax">');
    expect(auditHtml).toContain('<li>This element: link, Trail Shop</li>');
    // Fixture drafts never carry the screenshots.
    expect(JSON.stringify(buildMissedExport(s))).not.toContain('data:image/');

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
      groups: false,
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
      groups: false,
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

/**
 * Group verdicts (#177): the same problem on five pages is shown once, judged with "apply to all,
 * spot-check 2", and a spot-check that disagrees puts the rest of the group back one by one. The
 * findings are built by hand (the same header widget on five fixture pages), so the test depends
 * on the review flow only, not on what the engines find.
 */
describe('live review with group verdicts (integration)', () => {
  const PAGES_WITH_H1 = [
    'blank.html',
    'keyboard/ok.html',
    'keyboard/skip-link-missing-ok.html',
    'keyboard/focus-not-visible-ok.html',
    'keyboard/click-not-focusable-ok.html',
  ];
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

  const repeated = (pages: readonly string[]) =>
    pages.map((p) =>
      finding({
        ruleId: 'at/heading-widget',
        wcag: ['1.3.1'],
        url: fixtures.url(p),
        selector: 'h1',
        evidence: { html: '<h1 class="page-title"></h1>' },
        message: 'The page title widget is styled as a heading but read as plain text.',
      }),
    );

  it('judges a repeated problem once, opens two spot-checks, and splits the group when one differs', async () => {
    const list = repeated(PAGES_WITH_H1);
    expect(new Set(list.map(instanceKey)).size).toBe(1);
    const session = createSession({
      result: scanResult(list),
      reportPath: 'report.json',
      tester: 'Demo Tester',
    });
    const shown: { url: string; title: string | null; text: string }[] = [];
    const problems: unknown[] = [];
    const onShow = async ({ item, page }: ShowEvent) => {
      try {
        await panel(page).waitFor({ state: 'visible' });
        const host = page.locator('clear-a11y-review');
        const text = (await panel(page).textContent()) ?? '';
        shown.push({
          url: item.finding.page.url,
          title: await host.locator('#cr-title').textContent(),
          text,
        });
        const click = (name: string) =>
          host
            .getByRole('button', { name, exact: true })
            .click()
            .catch((err: unknown) => {
              if (!page.isClosed()) throw err;
            });
        if (shown.length === 1) {
          // The representative: shown once for the whole group, with the choice of how to apply.
          expect(text).toContain('This problem appears 5 times on 5 pages.');
          const spot = host.getByRole('radio', { name: 'All 5, then spot-check 2 of them' });
          await spot.check();
          expect(await spot.isChecked()).toBe(true);
          await click('Agree');
        } else if (shown.length === 2) {
          expect(text).toContain(
            'Agreed for 2 other instances. Next, spot-check 2 more instances.',
          );
          expect(text).toContain('Spot-check 1 of 2');
          expect(await host.getByRole('group', { name: 'Apply your verdict to' }).isVisible()).toBe(
            false,
          );
          await click('Agree');
        } else if (shown.length === 3) {
          expect(text).toContain('Spot-check 2 of 2');
          await click('Disagree');
        } else {
          if (shown.length === 4) expect(text).toContain('group verdict was withdrawn');
          expect(text).toContain('you are judging each one');
          await click('Agree');
        }
      } catch (err) {
        problems.push(err);
        await page.close().catch(() => undefined);
      }
    };

    const out = await runLiveReview({
      session,
      save: async () => undefined,
      browser,
      headless: true,
      onShow,
      // Always the last candidate: the spot-checks are the 2nd and 3rd pages.
      random: () => 0.999,
    });
    expect(problems).toEqual([]);
    expect(out.reason).toBe('complete');
    expect(shown.map((s) => s.url)).toEqual(PAGES_WITH_H1.map((p) => fixtures.url(p)));
    // One item at first, then the representative and its two spot-checks, then (after the
    // split) all five.
    expect(shown.map((s) => s.title)).toEqual([
      'Item 1 of 1',
      'Item 2 of 3',
      'Item 3 of 3',
      'Item 4 of 5',
      'Item 5 of 5',
    ]);

    const s = out.session;
    const key = instanceKey(list[0] as (typeof list)[number]);
    const [p1, p2, p3, p4, p5] = list.map((f) => f.id);
    expect(s.groups?.[key]).toMatchObject({
      representative: p1,
      verdict: 'confirmed',
      mode: 'one-by-one',
      spotChecks: [p2, p3],
      overruledBy: p3,
    });
    expect(s.verdicts[p3 as string]?.verdict).toBe('rejected');
    for (const id of [p1, p2, p4, p5]) {
      expect(s.verdicts[id as string]).toMatchObject({
        verdict: 'confirmed',
        group: { key, applied: false },
      });
    }
    expect(sessionStats(s)).toMatchObject({
      confirmed: 4,
      rejected: 1,
      groupApplied: 0,
      pending: 0,
    });
    expect(s.findings).toEqual(session.findings);
  }, 120_000);

  it('applies one verdict to every instance with "apply to all"', async () => {
    const list = repeated(PAGES_WITH_H1.slice(0, 3));
    const session = createSession({
      result: scanResult(list),
      reportPath: 'report.json',
      tester: 'Demo Tester',
    });
    const shown: string[] = [];
    const out = await runLiveReview({
      session,
      save: async () => undefined,
      browser,
      headless: true,
      onShow: async ({ item, page }) => {
        shown.push(item.finding.id);
        await panel(page).waitFor({ state: 'visible' });
        // "All 3 instances" is selected by default; Alt+Shift+A agrees from anywhere.
        await page.keyboard.press('Alt+Shift+KeyA').catch(() => undefined);
      },
    });
    expect(out.reason).toBe('complete');
    expect(shown).toEqual([list[0]?.id]);
    expect(sessionStats(out.session)).toMatchObject({
      confirmed: 3,
      pending: 0,
      liveDecided: 1,
      groupApplied: 2,
    });
  }, 120_000);
  it('carries a group answer to a new instance, and undoes it from the panel (#177)', async () => {
    const list = repeated(PAGES_WITH_H1.slice(0, 4));
    const [p1, p2, p3, p4] = list.map((f) => f.id) as [string, string, string, string];
    const key = instanceKey(list[0] as (typeof list)[number]);
    // The earlier review saw three pages and answered for the whole group.
    const earlier = decideItem(
      createSession({
        result: scanResult(list.slice(0, 3)),
        reportPath: 'report.json',
        tester: 'Sam',
        id: 'earlier',
      }),
      { findingId: p1, verdict: 'confirmed', mode: 'all' },
    ).session;
    // The new scan has a fourth page with the same problem, and one other question after it.
    const other = finding({
      url: fixtures.url(PAGES_WITH_H1[4] as string),
      selector: 'h1',
      message: 'The heading has no visible focus indicator.',
    });
    const carried = carryVerdicts(
      createSession({
        result: scanResult([...list, other]),
        reportPath: 'report-2.json',
        tester: 'Demo Tester',
      }),
      [earlier],
    );
    expect(carried.summary).toMatchObject({ groups: 1, groupApplied: 1 });
    expect(carried.session.verdicts[p4]?.carried?.fromGroup).toBe(true);

    const texts: string[] = [];
    const problems: unknown[] = [];
    const out = await runLiveReview({
      session: carried.session,
      save: async () => undefined,
      browser,
      headless: true,
      onShow: async ({ page }) => {
        try {
          await panel(page).waitFor({ state: 'visible' });
          const host = page.locator('clear-a11y-review');
          texts.push((await panel(page).textContent()) ?? '');
          const click = (name: string) =>
            host
              .getByRole('button', { name, exact: true })
              .click()
              .catch((err: unknown) => {
                if (!page.isClosed()) throw err;
              });
          const n = texts.length;
          if (n === 1) {
            // The only open question; the group is answered. Go back to it.
            expect(texts[0]).toContain('filled in from group answers');
            await click('Previous');
          } else if (n === 2) {
            expect(texts[1]).toContain('carried from the review by Sam');
            await click('Ask the group again');
          } else if (n === 3) {
            expect(texts[2]).toContain('The carried group answer was undone');
            expect(texts[2]).toContain('This problem appears 4 times on 4 pages.');
            await click('Agree');
          } else {
            await click('Agree');
          }
        } catch (err) {
          problems.push(err);
          await page.close().catch(() => undefined);
        }
      },
    });
    expect(problems).toEqual([]);
    expect(out.reason).toBe('complete');
    expect(texts).toHaveLength(4);
    const s = out.session;
    expect(s.groups?.[key]?.carried).toBeUndefined();
    for (const id of [p1, p2, p3, p4]) {
      expect(s.verdicts[id]).toMatchObject({ verdict: 'confirmed', group: { key } });
      expect(s.verdicts[id]?.carried).toBeUndefined();
    }
    expect(s.carry?.earlier[p4]).toMatchObject({ verdict: 'confirmed', reopened: true });
    expect(s.verdicts[other.id]).toMatchObject({ verdict: 'confirmed' });
  }, 120_000);

  it("walks a WCAG-EM sample in the sample's order: each page's findings, then the page itself (#183)", async () => {
    const pageA = fixtures.url('keyboard/focus-not-visible-ok.html');
    const pageB = fixtures.url('keyboard/ok.html'); // no findings, and not in the scan
    const pageC = fixtures.url('keyboard/click-not-focusable-ok.html');
    const list = [
      finding({ url: pageA, selector: 'h1', message: 'Finding on page A.' }),
      finding({ url: pageC, selector: 'h1', message: 'Finding on page C.' }),
    ];
    const sample = parseSampleFile(
      {
        v: 1,
        site: fixtures.url(''),
        seed: 'demo',
        perTemplate: 1,
        randomShare: 0.1,
        pages: 4,
        templates: [
          {
            id: 't1',
            patterns: ['/keyboard/:slug'],
            members: [pageC, pageA, fixtures.url('keyboard/focus-order-backward-ok.html')].map(
              (url) => ({ url, similarity: 1 }),
            ),
          },
          { id: 't2', patterns: ['/keyboard/ok.html'], members: [{ url: pageB, similarity: 1 }] },
        ],
        sample: [
          { url: pageC, template: 't1', reasons: ['template'] },
          { url: pageB, template: 't2', reasons: ['template'] },
          { url: pageA, template: 't1', reasons: ['random'] },
        ],
        coveredBy: { [fixtures.url('keyboard/focus-order-backward-ok.html')]: pageC },
      },
      'sample.json',
    );
    const session = createSession({
      result: scanResult(list),
      reportPath: 'report.json',
      tester: 'Demo Tester',
      sample,
    });
    expect(session.scope.pages).toEqual([pageC, pageB, pageA]);
    const shown: string[] = [];
    const problems: unknown[] = [];
    const host = (page: Page) => page.locator('clear-a11y-review');
    const click = (page: Page, name: string) =>
      host(page)
        .getByRole('button', { name, exact: true })
        .click()
        .catch((err: unknown) => {
          if (!page.isClosed()) throw err;
        });
    const onShow = async ({ item, position, page }: ShowEvent) => {
      shown.push(`finding ${item.finding.page.url}`);
      try {
        await panel(page).waitFor({ state: 'visible' });
        expect(await host(page).locator('#cr-title').textContent()).toBe(`Item ${position} of 5`);
        await page.keyboard.press('Alt+Shift+KeyA').catch(() => undefined);
      } catch (err) {
        problems.push(err);
        await page.close().catch(() => undefined);
      }
    };
    const onShowPage = async ({ stop, position, page }: ShowPageEvent) => {
      shown.push(`page ${stop.url}`);
      try {
        await panel(page).waitFor({ state: 'visible' });
        await host(page).locator('#cr-page-h').waitFor({ state: 'visible' });
        expect(await host(page).locator('#cr-title').textContent()).toBe(`Item ${position} of 5`);
        const text = (await panel(page).textContent()) ?? '';
        if (stop.url === pageC) {
          expect(text).toContain('Sampled page 1 of 3');
          expect(text).toContain('In the sample as the example of its template.');
          expect(text).toContain('Template t1: 3 pages found with this layout.');
          expect(text).toContain('You decided 1 of its 1 finding.');
          // Agree's shortcut marks the page reviewed at a page stop.
          await page.keyboard.press('Alt+Shift+KeyA').catch(() => undefined);
        } else if (stop.url === pageB) {
          expect(text).toContain('Sampled page 2 of 3');
          expect(text).toContain('did not load this page');
          await click(page, 'Not now');
        } else {
          expect(text).toContain('Sampled page 3 of 3');
          expect(text).toContain('a random pick');
          await host(page).locator('#cr-pnote').fill('Checked with the keyboard and at 200%.');
          await click(page, 'Page reviewed');
        }
      } catch (err) {
        problems.push(err);
        await page.close().catch(() => undefined);
      }
    };

    const out = await runLiveReview({
      session,
      save: async () => undefined,
      browser,
      headless: true,
      onShow,
      onShowPage,
      groups: false,
    });
    expect(problems).toEqual([]);
    expect(out.reason).toBe('complete');
    expect(shown).toEqual([
      `finding ${pageC}`,
      `page ${pageC}`,
      `page ${pageB}`,
      `finding ${pageA}`,
      `page ${pageA}`,
    ]);
    const pages = out.session.sample?.pages ?? [];
    expect(pages.map((p) => [p.url, p.review?.status])).toEqual([
      [pageC, 'reviewed'],
      [pageB, 'skipped'],
      [pageA, 'reviewed'],
    ]);
    expect(pages[2]?.review?.note).toBe('Checked with the keyboard and at 200%.');
    for (const p of pages) expect(p.review?.timeSpentMs).toBeGreaterThan(0);
    expect(sampleCoverage(out.session)).toEqual({
      sampled: 3,
      reviewed: 2,
      skipped: 1,
      open: 0,
      templates: 2,
      templatesReviewed: 1,
      pagesFound: 4,
      pagesRepresented: 3,
    });
    expect(sessionStats(out.session)).toMatchObject({ confirmed: 2, pending: 0 });
    expect(out.session.cursor).toBeUndefined();
    expect(out.session.findings).toEqual(session.findings);
  }, 120_000);
});
