import { instanceKey, type Finding } from '@clear-a11y/core';
import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { sessionCalibration } from './calibration.js';
import {
  applyGroupVerdict,
  decideItem,
  groupModesFor,
  pickSpotChecks,
  SPOT_CHECK_COUNT,
} from './groups.js';
import { importReportAnswers } from './import.js';
import { toOverlayItem } from './live.js';
import { buildQueue, nextIndex, nextPending, reviewGroups } from './queue.js';
import { ReviewSessionSchema, type ReviewSession } from './schema.js';
import { applyVerdict, createSession, sessionStats } from './session.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const page = (n: number) => `http://127.0.0.1:4173/p${n}.html`;

/** The same icon button, with no accessible name, in the header of `pages` pages. */
const headerButtons = (pages: number, html = '<button class="icon-btn"><svg></svg></button>') =>
  Array.from({ length: pages }, (_, i) =>
    finding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      url: page(i + 1),
      selector: `#hdr-${i + 1} > button`,
      evidence: { html },
      message: 'The button has no accessible name.',
    }),
  );

/** A different broken button with the same rule: a different problem. */
const otherButton = () =>
  finding({
    ruleId: 'static/button-name',
    wcag: ['4.1.2'],
    url: page(1),
    selector: '#cart',
    evidence: { html: '<button class="cart-btn" type="button"></button>' },
    message: 'The button has no accessible name.',
  });

const sessionOf = (findings: Finding[]): ReviewSession =>
  createSession({
    result: scanResult(findings),
    reportPath: 'report.json',
    tester: 'Sam Tester',
    now: NOW,
    id: 'group-session',
  });

/** Always picks the last remaining candidate: a fixed shuffle for tests. */
const fixedRandom = () => 0.999;

const ids = (list: readonly { finding: Finding }[]) => list.map((q) => q.finding.id);

/** The n-th item (throws instead of a non-null assertion). */
const at = <T>(list: readonly T[], n: number): T => {
  const v = list[n];
  if (v === undefined) throw new Error(`no item ${n}`);
  return v;
};

describe('the queue shows each group once', () => {
  it('queues the representative with its count and hides the other instances', () => {
    const repeated = headerButtons(3);
    const other = otherButton();
    const s = sessionOf([...repeated, other]);
    expect(new Set(repeated.map(instanceKey)).size).toBe(1);
    expect(instanceKey(other)).not.toBe(instanceKey(repeated[0] as Finding));

    const q = buildQueue(s);
    expect(q).toHaveLength(2);
    const rep = q.find((i) => i.group);
    expect(rep?.finding.id).toBe(repeated[0]?.id);
    expect(rep?.group).toMatchObject({ instances: 3, pages: 3, role: 'representative' });
    expect(q.find((i) => i.finding.id === other.id)?.group).toBeUndefined();
    // The session keeps every finding.
    expect(s.findings).toHaveLength(4);
  });

  it('queues every finding on its own with groups off', () => {
    const s = sessionOf(headerButtons(3));
    expect(buildQueue(s, { groups: false })).toHaveLength(3);
    expect(buildQueue(s, { groups: false }).every((i) => !i.group)).toBe(true);
  });

  it('counts the same problem in two states of one page once per page', () => {
    const a = finding({ url: page(1), selector: '#x', evidence: { html: '<a class="more">' } });
    const b = finding({
      url: page(1),
      selector: '#x',
      state: 'menu:open#nav',
      evidence: { html: '<a class="more">' },
    });
    const [rep] = buildQueue(sessionOf([a, b]));
    expect(rep?.group).toMatchObject({ instances: 2, pages: 1 });
  });
});

describe('group verdicts', () => {
  it('applies to all: every instance gets its own verdict pointing to the group decision', () => {
    const list = headerButtons(4);
    const s = sessionOf(list);
    const [rep, ...others] = list as [Finding, ...Finding[]];
    const { session, notice } = decideItem(s, {
      findingId: rep.id,
      verdict: 'confirmed',
      note: 'Header icon button, every page.',
      mode: 'all',
      timeSpentMs: 6000,
      now: NOW,
    });
    const key = instanceKey(rep);
    expect(session.groups?.[key]).toMatchObject({
      key,
      representative: rep.id,
      verdict: 'confirmed',
      mode: 'all',
      members: list.map((f) => f.id),
      spotChecks: [],
      decidedAt: NOW.toISOString(),
    });
    expect(session.verdicts[rep.id]).toMatchObject({
      verdict: 'confirmed',
      timeSpentMs: 6000,
      group: { key, applied: false },
    });
    for (const f of others) {
      expect(session.verdicts[f.id]).toEqual({
        findingId: f.id,
        verdict: 'confirmed',
        note: 'Header icon button, every page.',
        decidedAt: NOW.toISOString(),
        timeSpentMs: 0,
        source: 'live',
        group: { key, applied: true },
      });
    }
    expect(notice).toBe('Agreed for 3 other instances of this problem.');
    // Findings and tiers never change; nothing is left to review.
    expect(session.findings).toEqual(s.findings);
    expect(nextPending(buildQueue(session))).toBe(-1);
    expect(sessionStats(session)).toMatchObject({
      confirmed: 4,
      pending: 0,
      liveDecided: 1,
      groupApplied: 3,
      itemTimeMs: 6000,
      averageItemMs: 6000,
    });
    // The session still parses: the format is unchanged for older readers too.
    expect(ReviewSessionSchema.parse(session)).toEqual(session);
  });

  it('spot-checks two other instances on other pages, opened right after the decision', () => {
    const list = headerButtons(6);
    const s = sessionOf(list);
    const rep = list[0] as Finding;
    const { session, notice } = decideItem(s, {
      findingId: rep.id,
      verdict: 'rejected',
      mode: 'spot-check',
      now: NOW,
      random: fixedRandom,
    });
    const decision = session.groups?.[instanceKey(rep)];
    expect(decision?.mode).toBe('spot-check');
    expect(decision?.spotChecks).toHaveLength(SPOT_CHECK_COUNT);
    expect(decision?.spotChecks).not.toContain(rep.id);
    // The checks have no verdict yet; the other three got the group's.
    for (const id of decision?.spotChecks ?? []) expect(session.verdicts[id]).toBeUndefined();
    expect(sessionStats(session)).toMatchObject({ rejected: 4, groupApplied: 3, pending: 2 });
    expect(notice).toBe('Disagreed for 3 other instances. Next, spot-check 2 more instances.');

    const q = buildQueue(session);
    expect(ids(q)).toEqual([
      rep.id,
      ...list.filter((f) => decision?.spotChecks.includes(f.id)).map((f) => f.id),
    ]);
    const first = nextIndex(q, rep.id);
    expect(q[first]?.group).toMatchObject({ role: 'spot-check' });

    // Both checks agree: the decision stands and the queue goes on after the representative.
    let next = session;
    for (const id of decision?.spotChecks ?? []) {
      const out = decideItem(next, { findingId: id, verdict: 'rejected', now: NOW });
      next = out.session;
      expect(out.notice).toMatch(/^Matches the group decision\./);
    }
    expect(next.groups?.[instanceKey(rep)]?.mode).toBe('spot-check');
    expect(sessionStats(next)).toMatchObject({ rejected: 6, groupApplied: 3, pending: 0 });
    expect(nextIndex(buildQueue(next), decision?.spotChecks[1] as string)).toBe(-1);
  });

  it('withdraws the group verdict when a spot-check disagrees, and queues the group one by one', () => {
    const list = headerButtons(5);
    const rep = list[0] as Finding;
    const decided = decideItem(sessionOf(list), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'spot-check',
      random: fixedRandom,
    }).session;
    const check = decided.groups?.[instanceKey(rep)]?.spotChecks[0] as string;
    const { session, notice } = decideItem(decided, { findingId: check, verdict: 'rejected' });
    const decision = session.groups?.[instanceKey(rep)];
    expect(decision).toMatchObject({
      mode: 'one-by-one',
      overruledBy: check,
      verdict: 'confirmed',
    });
    expect(notice).toMatch(/withdrawn: the other 2 instances are back in the queue/);
    // Only what the tester judged is left: the representative and the spot-check.
    expect(Object.keys(session.verdicts).sort()).toEqual([rep.id, check].sort());
    expect(session.verdicts[check]).toMatchObject({
      verdict: 'rejected',
      group: { applied: false },
    });
    const q = buildQueue(session);
    expect(q).toHaveLength(5);
    expect(q.filter((i) => i.group?.role === 'member')).toHaveLength(4);
  });

  it('one by one: only the representative is decided and the others are queued', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const { session, notice } = decideItem(sessionOf(list), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'one-by-one',
    });
    expect(Object.keys(session.verdicts)).toEqual([rep.id]);
    expect(notice).toBe(
      'Agreed. The other 2 instances of this problem are in the queue to judge one by one.',
    );
    const q = buildQueue(session);
    expect(q.map((i) => i.group?.role)).toEqual(['representative', 'member', 'member']);
    expect(nextIndex(q, rep.id)).toBe(1);
    const member = list[1] as Finding;
    const next = decideItem(session, { findingId: member.id, verdict: 'rejected' }).session;
    expect(next.verdicts[member.id]).toMatchObject({
      verdict: 'rejected',
      group: { key: instanceKey(rep), applied: false },
    });
  });

  it('re-deciding replaces the applied verdicts but keeps the ones judged on their own', () => {
    const list = headerButtons(4);
    const [rep, judged, ...rest] = list as [Finding, Finding, ...Finding[]];
    let s = decideItem(sessionOf(list), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'one-by-one',
    }).session;
    s = decideItem(s, { findingId: judged.id, verdict: 'confirmed' }).session;
    const out = decideItem(s, { findingId: rep.id, verdict: 'rejected', mode: 'all' });
    expect(out.session.verdicts[judged.id]?.verdict).toBe('confirmed');
    for (const f of rest) {
      expect(out.session.verdicts[f.id]).toMatchObject({
        verdict: 'rejected',
        group: { applied: true },
      });
    }
    expect(out.notice).toBe(
      'Disagreed for 2 other instances of this problem. The instance you judged on its own keeps your verdict.',
    );
    // Back to "Agree, all": the applied verdicts follow, the one judged alone still doesn't.
    const again = decideItem(out.session, { findingId: rep.id, verdict: 'confirmed' }).session;
    for (const f of rest) expect(again.verdicts[f.id]?.verdict).toBe('confirmed');
    expect(again.verdicts[judged.id]?.group?.applied).toBe(false);
  });

  it('skip never spreads: it withdraws an earlier decision and leaves the others not reviewed', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const all = decideItem(sessionOf(list), { findingId: rep.id, verdict: 'confirmed' }).session;
    const { session } = decideItem(all, { findingId: rep.id, verdict: 'skipped', mode: 'all' });
    expect(session.groups?.[instanceKey(rep)]).toBeUndefined();
    expect(Object.keys(session.verdicts)).toEqual([rep.id]);
    expect(session.verdicts[rep.id]?.verdict).toBe('skipped');
    expect(sessionStats(session)).toMatchObject({ skipped: 1, pending: 2, groupApplied: 0 });
    // The representative stays the only way into the group.
    expect(buildQueue(session)).toHaveLength(1);
  });

  it('queues the other instances when the representative was decided outside a group', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const { session } = importReportAnswers(sessionOf(list), {
      tool: 'clear-a11y',
      answers: [{ findingId: rep.id, answer: 'no' }],
    });
    expect(buildQueue(session)).toHaveLength(3);
    // A plain verdict without a group (a session from before #177) behaves the same way.
    const old = applyVerdict(sessionOf(list), { findingId: rep.id, verdict: 'rejected' });
    expect(buildQueue(old)).toHaveLength(3);
  });

  it('decides findings without a group, and every finding with groups off, on their own', () => {
    const list = headerButtons(3);
    const off = decideItem(
      sessionOf(list),
      { findingId: (list[0] as Finding).id, verdict: 'confirmed', mode: 'all' },
      { groups: false },
    ).session;
    expect(Object.keys(off.verdicts)).toHaveLength(1);
    expect(off.groups).toBeUndefined();
    const single = otherButton();
    const alone = decideItem(sessionOf([single]), { findingId: single.id, verdict: 'confirmed' });
    expect(alone.session.verdicts[single.id]?.group).toBeUndefined();
    expect(alone.notice).toBeUndefined();
  });

  it('refuses a representative that is not in the group', () => {
    const list = headerButtons(2);
    const s = sessionOf(list);
    const [group] = reviewGroups(s);
    expect(() =>
      applyGroupVerdict(s, group as NonNullable<typeof group>, {
        findingId: 'nope',
        verdict: 'confirmed',
      }),
    ).toThrow(/no finding nope/);
  });
});

describe('spot-check choice and modes', () => {
  it('prefers other pages than the representative, then different pages', () => {
    const same = [1, 2, 3].map((n) => finding({ url: page(1), selector: `#s${n}` }));
    const onTwo = [1, 2].map((n) => finding({ url: page(2), selector: `#t${n}` }));
    const onThree = finding({ url: page(3), selector: '#u' });
    for (const r of [0, 0.3, 0.6, 0.999]) {
      const picked = pickSpotChecks([...same, ...onTwo, onThree], page(1), 2, () => r);
      const pages = picked.map(
        (id) => [...same, ...onTwo, onThree].find((f) => f.id === id)?.page.url,
      );
      expect(pages.sort()).toEqual([page(2), page(3)]);
    }
  });

  it('takes what there is, and survives a random source out of range', () => {
    const list = [finding({ selector: '#a' }), finding({ selector: '#b' })];
    expect(pickSpotChecks(list, page(9), 5, () => 1)).toHaveLength(2);
    expect(pickSpotChecks([], page(9), 2, () => -3)).toEqual([]);
  });

  it('offers spot-checks only when they leave instances to apply to', () => {
    expect(groupModesFor(2)).toEqual(['all', 'one-by-one']);
    expect(groupModesFor(3)).toEqual(['all', 'one-by-one']);
    expect(groupModesFor(4)).toEqual(['all', 'spot-check', 'one-by-one']);
  });
});

describe('group verdicts in the overlay, calibration and audit report', () => {
  it('describes the group for the overlay', () => {
    const list = headerButtons(5);
    const s = sessionOf(list);
    const rep = at(buildQueue(s), 0);
    expect(toOverlayItem(rep, 1, 1, 1).group).toEqual({
      instances: 5,
      pages: 5,
      role: 'representative',
      modes: ['all', 'spot-check', 'one-by-one'],
      mode: 'all',
    });
    expect(toOverlayItem(rep, 1, 1, 1, undefined, { mode: 'spot-check' }).group?.mode).toBe(
      'spot-check',
    );
    const decided = decideItem(s, {
      findingId: (list[0] as Finding).id,
      verdict: 'confirmed',
      mode: 'spot-check',
      random: fixedRandom,
    });
    const q = buildQueue(decided.session);
    const check = at(
      q.filter((i) => i.group?.role === 'spot-check'),
      0,
    );
    const item = toOverlayItem(check, 2, 3, 2, undefined, { notice: decided.notice ?? '' });
    expect(item.group).toEqual({
      instances: 5,
      pages: 5,
      role: 'spot-check',
      groupVerdict: 'confirmed',
      check: { n: 1, of: 2 },
    });
    expect(item.notice).toBe(decided.notice);
    // Re-opening the representative shows the mode it was decided with.
    expect(toOverlayItem(at(q, 0), 1, 3, 2).group?.mode).toBe('spot-check');
    // A group of two never offers a spot-check, even if it was the last choice.
    const pair = at(buildQueue(sessionOf(headerButtons(2))), 0);
    expect(toOverlayItem(pair, 1, 1, 1, undefined, { mode: 'spot-check' }).group?.mode).toBe('all');
  });

  it('marks applied verdicts in calibration and the audit report', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const { session } = decideItem(sessionOf(list), { findingId: rep.id, verdict: 'confirmed' });
    const answers = sessionCalibration(session, '0.1.0', NOW).answers;
    expect(answers).toHaveLength(3);
    expect(answers.find((a) => a.findingId === rep.id)?.appliedFromGroup).toBeUndefined();
    expect(answers.filter((a) => a.appliedFromGroup === instanceKey(rep))).toHaveLength(2);

    const audit = buildAuditReport(session, { name: 'clear-a11y', version: '0.1.0' }, NOW);
    expect(audit.summary).toMatchObject({ confirmed: 3, notReviewed: 0 });
    const html = renderAuditHtml(audit);
    expect(html.match(/applied the verdict here/g)).toHaveLength(2);
  });
});
