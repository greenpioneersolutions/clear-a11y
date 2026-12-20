import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  launchBrowser,
  startStaticServer,
  type BrowserSession,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import type { Finding, ScanResult } from '@clear-a11y/core';
import { retest, scan } from '@clear-a11y/runner';
import { fixturesSiteDir } from '@clear-a11y/test-utils';
import {
  buildQueue,
  carryVerdicts,
  createSession,
  decideItem,
  findEarlierSessions,
  runLiveReview,
  saveSession,
  sessionDir,
  sessionStats,
  startIndex,
  type ReviewSession,
  type ShowEvent,
} from '../src/index.js';

const config = { output: { screenshots: false } };
// The engines the retest fixture is built for (as in the runner's retest test).
const only = ['static', 'keyboard', 'at'];
const RULE = 'keyboard/click-not-focusable';

const panel = (page: Page) => page.locator('clear-a11y-review aside.panel');

/** Every queued item confirmed, as a tester agreeing with each group or finding would. */
function reviewAll(session: ReviewSession, now: Date): ReviewSession {
  let s = session;
  for (let guard = 0; guard < 200; guard++) {
    const queue = buildQueue(s);
    const at = startIndex(s, queue);
    if (at === -1) return s;
    const item = queue[at];
    if (!item) return s;
    s = decideItem(s, { findingId: item.finding.id, verdict: 'confirmed', now }).session;
  }
  throw new Error('the queue never emptied');
}

/**
 * Review, retest and review again on the retest fixture (#178): questions whose evidence did not
 * change are filled in and never shown, changed ones are asked again with the earlier verdict.
 */
describe('carrying verdicts across a retest (integration)', () => {
  let dir: string;
  let server: StaticServer;
  let browser: BrowserSession;
  let url: string;
  let before: ScanResult;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clear-a11y-carry-'));
    await cp(join(fixturesSiteDir(), 'retest', 'before.html'), join(dir, 'wishlist.html'));
    server = await startStaticServer({ root: dir });
    url = server.url('/wishlist.html');
    browser = await launchBrowser();
    before = await scan({ targets: [url], config, only, states: false, session: browser });
    // The fixed page, except that #promo was left as it was and #print got a new label.
    const after = await readFile(join(fixturesSiteDir(), 'retest', 'after.html'), 'utf-8');
    const changed = after.replace(
      '>Print list</div>',
      `>Print the list</div>\n      <div id="promo" class="btn" onclick="say('Coupon applied')">Apply coupon</div>`,
    );
    expect(changed).not.toBe(after);
    await writeFile(join(dir, 'wishlist.html'), changed);
  }, 180_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('pre-fills unchanged questions and asks changed ones again', async () => {
    const root = join(dir, 'review');
    const of = (s: { findings: Finding[] }, selector: string) => {
      const f = s.findings.find((x) => x.ruleId === RULE && x.target.selector === selector);
      if (!f) throw new Error(`no ${RULE} finding on ${selector}`);
      return f;
    };

    // 1. The first review: every finding confirmed.
    const first = reviewAll(
      createSession({ result: before, reportPath: 'report.json', tester: 'Sam' }),
      new Date('2026-12-04T10:00:00.000Z'),
    );
    expect(sessionStats(first).pending).toBe(0);
    await saveSession(sessionDir(root, first.id), first);

    // 2. Retest after the fixes.
    const result = await retest({
      previous: before,
      previousFile: 'report.json',
      config,
      only,
      states: false,
      session: browser,
    });
    const statusOf = (selector: string) =>
      result.retest?.items.find((i) => i.previous.target.selector === selector)?.status;
    expect(statusOf('#promo')).toBe('still-open');
    expect(statusOf('#print')).toBe('still-open');
    expect(statusOf('#save')).toBe('resolved');

    // 3. A new review of the retest report carries what did not change.
    const fresh = createSession({ result, reportPath: 'report-2.json', tester: 'Sam' });
    const found = await findEarlierSessions(root, fresh);
    expect(found.sessions.map((s) => s.id)).toEqual([first.id]);
    const carried = carryVerdicts(fresh, found.sessions, { retest: result.retest });
    const session = carried.session;
    const promo = of(session, '#promo');
    const print = of(session, '#print');
    // Same id as before: the selector did not change.
    expect(promo.id).toBe(of(before, '#promo').id);
    expect(print.id).toBe(of(before, '#print').id);
    expect(session.verdicts[promo.id]).toMatchObject({
      verdict: 'confirmed',
      carried: { session: first.id, tester: 'Sam' },
    });
    expect(session.verdicts[print.id]).toBeUndefined();
    expect(session.carry?.earlier[print.id]).toMatchObject({
      verdict: 'confirmed',
      session: first.id,
      changed: expect.arrayContaining(['html', 'target']),
    });
    // Resolved findings are not in the new report, so nothing was carried to them.
    expect(session.findings.some((f) => f.target.selector === '#save')).toBe(false);
    expect(carried.summary.carried).toBeGreaterThanOrEqual(1);
    expect(carried.summary.askedAgain).toBeGreaterThanOrEqual(1);
    // A verdict never changes a finding.
    expect(session.findings).toEqual(fresh.findings);

    // 4. The live review shows the changed question with the earlier verdict, never the carried one.
    const shown: string[] = [];
    const texts = new Map<string, string>();
    const problems: unknown[] = [];
    const onShow = async ({ item, page }: ShowEvent) => {
      const f = item.finding;
      shown.push(f.id);
      try {
        await panel(page).waitFor({ state: 'visible' });
        texts.set(f.id, (await panel(page).textContent()) ?? '');
        await page.keyboard.press('Alt+Shift+KeyS').catch((err: unknown) => {
          if (!page.isClosed()) throw err;
        });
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
    });
    expect(problems).toEqual([]);
    expect(out.reason).toBe('complete');
    expect(shown).not.toContain(promo.id);
    expect(shown).toContain(print.id);
    expect(texts.get(print.id)).toContain('Earlier verdict by Sam on 2026-12-04: Agreed.');
    expect(texts.get(shown[0] as string)).toContain('carried from an earlier review');
    // The carried verdict is still there, marked; the changed question got a fresh answer.
    expect(out.session.verdicts[promo.id]?.carried?.session).toBe(first.id);
    expect(out.session.verdicts[print.id]).toMatchObject({ verdict: 'skipped' });
    expect(out.session.verdicts[print.id]?.carried).toBeUndefined();
  }, 240_000);
});
