import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { instanceKey, type Finding, type RetestItem } from '@clear-a11y/core';
import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { sessionCalibration } from './calibration.js';
import {
  canonicalJson,
  carriedCount,
  carryVerdicts,
  describeCarried,
  describeChanges,
  describeEarlier,
  evidenceChanges,
  evidenceFingerprint,
  carriedFromGroupCount,
  reopenCarried,
  reopenCarriedGroup,
  reuseKey,
  screenshotHash,
} from './carry.js';
import { decideItem } from './groups.js';
import { importReportAnswers } from './import.js';
import { carriedNotice, reopenItem, toOverlayItem } from './live.js';
import { buildQueue, startIndex } from './queue.js';
import { ReviewSessionSchema, type ReviewSession } from './schema.js';
import { applyVerdict, createSession, sessionStats } from './session.js';
import { findEarlierSessions, saveSession } from './store.js';
import { finding, scanResult } from '../../test/data.js';

const FIRST = new Date('2026-12-04T10:00:00.000Z');
const SECOND = new Date('2026-12-18T09:00:00.000Z');
const THIRD = new Date('2026-12-20T09:00:00.000Z');
const url = 'http://127.0.0.1:4173/checkout.html';

/** A low-contrast label: name, html and measured values the question depends on. */
const contrast = (over: Parameters<typeof finding>[0] = {}) =>
  finding({
    ruleId: 'visual/contrast-text',
    wcag: ['1.4.3'],
    tier: 'needs-review',
    question: 'Is this text readable against its background?',
    url,
    selector: '#total',
    target: { selector: '#total', role: 'paragraph', name: 'Total 42 euros' },
    evidence: {
      html: '<p id="total" class="sum">Total 42 euros</p>',
      data: { ratio: 3.1, foreground: '#888', background: '#fff' },
    },
    message: 'The text "Total 42 euros" has a contrast ratio of 3.1:1.',
    ...over,
  });

const sessionOf = (findings: Finding[], id: string, now: Date, tester = 'Sam'): ReviewSession =>
  createSession({ result: scanResult(findings), reportPath: 'report.json', tester, now, id });

const decide = (
  s: ReviewSession,
  f: Finding,
  verdict: 'confirmed' | 'rejected' | 'skipped',
  now: Date,
  note?: string,
) =>
  applyVerdict(s, {
    findingId: f.id,
    verdict,
    timeSpentMs: 4000,
    now,
    ...(note ? { note } : {}),
  });

describe('the reuse key', () => {
  it('is the same for an unchanged finding, whatever the key order of its measured values', () => {
    const a = contrast();
    const b = contrast({
      evidence: {
        html: '<p id="total" class="sum">Total 42 euros</p>',
        data: { background: '#fff', foreground: '#888', ratio: 3.1 },
      },
    });
    expect(a.id).toBe(b.id);
    expect(reuseKey(a)).toBe(reuseKey(b));
    expect(evidenceChanges(a, b)).toEqual([]);
  });

  it('changes with the accessible name, a measured value or the html', () => {
    const base = contrast();
    const renamed = contrast({
      target: { selector: '#total', role: 'paragraph', name: 'Total 43 euros' },
    });
    const measured = contrast({
      evidence: {
        html: '<p id="total" class="sum">Total 42 euros</p>',
        data: { ratio: 3.4, foreground: '#888', background: '#fff' },
      },
    });
    const html = contrast({
      evidence: {
        html: '<p id="total" class="sum big">Total 42 euros</p>',
        data: { ratio: 3.1, foreground: '#888', background: '#fff' },
      },
    });
    for (const changed of [renamed, measured, html]) {
      expect(changed.id).toBe(base.id);
      expect(reuseKey(changed)).not.toBe(reuseKey(base));
    }
    expect(evidenceChanges(base, renamed)).toEqual(['target']);
    expect(evidenceChanges(base, measured)).toEqual(['measured']);
    // The class is part of the instance key's html signature too.
    expect(evidenceChanges(base, html)).toEqual(['instance', 'html']);
  });

  it('changes with the announcement and the question', () => {
    const base = contrast({ evidence: { announcement: 'Total, 42 euros' } });
    expect(reuseKey(contrast({ evidence: { announcement: 'Total' } }))).not.toBe(reuseKey(base));
    expect(
      evidenceChanges(base, contrast({ evidence: { announcement: 'Total, 42 euros' } })),
    ).toEqual([]);
    expect(
      evidenceChanges(
        base,
        contrast({
          evidence: { announcement: 'Total, 42 euros' },
          question: 'Can you read this text?',
        }),
      ),
    ).toEqual(['text']);
  });

  it('ignores runs of whitespace in the html and the name', () => {
    const spaced = contrast({
      target: { selector: '#total', role: 'paragraph', name: ' Total  42 euros ' },
      evidence: {
        html: '<p id="total"  class="sum">Total\n  42 euros</p>',
        data: { ratio: 3.1, foreground: '#888', background: '#fff' },
      },
    });
    expect(evidenceChanges(contrast(), spaced)).toEqual([]);
    expect(reuseKey(spaced)).toBe(reuseKey(contrast()));
  });

  it('compares screenshot crops only when both scans took one', () => {
    const shot = (s?: string) =>
      contrast({
        evidence: {
          html: '<p id="total" class="sum">Total 42 euros</p>',
          data: { ratio: 3.1, foreground: '#888', background: '#fff' },
          ...(s ? { screenshot: s } : {}),
        },
      });
    const a = shot('artifacts/visual-contrast-total-1a2b3c4d.png');
    const b = shot('artifacts/visual-contrast-total-9f8e7d6c.png');
    const none = shot();
    expect(reuseKey(a)).toBe(reuseKey(b));
    expect(evidenceFingerprint(a).key).toBe(evidenceFingerprint(none).key);
    expect(evidenceFingerprint(a).parts.screenshot).toBe('1a2b3c4d');
    expect(evidenceChanges(a, b)).toEqual(['screenshot']);
    expect(evidenceChanges(a, none)).toEqual([]);
    expect(evidenceChanges(a, shot('artifacts/other-name-1a2b3c4d.png'))).toEqual([]);
  });

  it('reads the crop hash from the file name, and hashes anything else', () => {
    expect(screenshotHash('artifacts/a-b-DEADBEEF.png')).toBe('deadbeef');
    expect(screenshotHash('data:image/png;base64,AAAA')).toMatch(/^[0-9a-f]{14}$/);
    // Long adversarial input: only the tail is read, so this returns at once.
    const evil = `${'-0'.repeat(50_000)}.png`;
    const started = Date.now();
    expect(screenshotHash(evil)).toMatch(/^[0-9a-f]+$/);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('reads the focus path only where it bears on the finding', () => {
    const stop = (index: number, selector: string, backward = false) => ({
      index,
      selector,
      rect: { x: index * 10, y: 0, width: 10, height: 10 },
      ...(backward ? { backward: true } : {}),
    });
    const order = (path: ReturnType<typeof stop>[]) =>
      finding({
        ruleId: 'keyboard/focus-order-backward',
        wcag: ['2.4.3'],
        tier: 'likely',
        url,
        selector: '#pay',
        evidence: { focusPath: path },
        message: 'Focus jumps backward from #pay to #name.',
      });
    const base = order([stop(0, '#logo'), stop(1, '#pay'), stop(2, '#name', true)]);
    // A link added earlier on the page moves every stop: not a change.
    const moved = order([
      stop(0, '#logo'),
      stop(1, '#help'),
      stop(2, '#pay'),
      stop(3, '#name', true),
    ]);
    expect(evidenceChanges(base, moved)).toEqual([]);
    // The jump now lands somewhere else: a change.
    const other = order([stop(0, '#logo'), stop(1, '#pay'), stop(2, '#email', true)]);
    expect(evidenceChanges(base, other)).toEqual(['focus']);
  });

  it('sorts object keys at every level', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('describes what changed in words', () => {
    expect(describeChanges(['html'])).toBe('the HTML');
    expect(describeChanges(['html', 'target', 'measured'])).toBe(
      'the HTML, the accessible name or role and the measured values',
    );
  });
});

describe('carrying verdicts forward', () => {
  it('fills in verdicts whose evidence has not changed, and asks again where it changed', () => {
    const total = contrast();
    const label = contrast({
      selector: '#coupon',
      target: { selector: '#coupon', name: 'Coupon code' },
      message: 'The text "Coupon code" has a contrast ratio of 2.9:1.',
    });
    let first = sessionOf([total, label], 'first', FIRST);
    first = decide(first, total, 'confirmed', FIRST, 'Grey on white.');
    first = decide(first, label, 'rejected', FIRST);

    const relabelled = contrast({
      selector: '#coupon',
      target: { selector: '#coupon', name: 'Discount code' },
      message: 'The text "Discount code" has a contrast ratio of 2.9:1.',
    });
    const next = sessionOf([contrast(), relabelled], 'second', SECOND, 'Alex');
    const { session, summary } = carryVerdicts(next, [first], { now: SECOND });

    expect(summary).toEqual({
      carried: 1,
      askedAgain: 1,
      read: 1,
      sessions: [{ id: 'first', tester: 'Sam', createdAt: FIRST.toISOString() }],
      groups: 0,
      groupApplied: 0,
    });
    expect(session.verdicts[total.id]).toEqual({
      findingId: total.id,
      verdict: 'confirmed',
      note: 'Grey on white.',
      decidedAt: FIRST.toISOString(),
      timeSpentMs: 0,
      source: 'live',
      carried: { session: 'first', tester: 'Sam', carriedAt: SECOND.toISOString() },
    });
    expect(session.verdicts[relabelled.id]).toBeUndefined();
    expect(session.carry?.earlier[relabelled.id]).toEqual({
      verdict: 'rejected',
      decidedAt: FIRST.toISOString(),
      session: 'first',
      tester: 'Sam',
      changed: ['target', 'text'],
    });
    expect(ReviewSessionSchema.safeParse(session).success).toBe(true);

    // The carried item is not asked: the queue starts at the changed one, with the old verdict.
    const queue = buildQueue(session);
    const start = queue[startIndex(session, queue)];
    expect(start?.finding.id).toBe(relabelled.id);
    expect(start?.earlier?.verdict).toBe('rejected');
    // A verdict never changes a finding.
    expect(session.findings).toEqual(next.findings);
    expect(session.findings.every((f) => f.tier === 'needs-review')).toBe(true);
  });

  it('uses only the latest earlier verdict, and never carries a skip', () => {
    const f = contrast();
    const a = decide(sessionOf([f], 'a', FIRST), f, 'confirmed', FIRST);
    const b = decide(sessionOf([f], 'b', SECOND), f, 'skipped', SECOND);
    const fresh = sessionOf([f], 'c', THIRD);
    const out = carryVerdicts(fresh, [a, b], { now: THIRD });
    expect(out.summary.carried).toBe(0);
    expect(out.session).toBe(fresh);

    const rejectedLater = decide(sessionOf([f], 'b', SECOND), f, 'rejected', SECOND);
    const later = carryVerdicts(fresh, [a, rejectedLater], { now: THIRD });
    expect(later.session.verdicts[f.id]).toMatchObject({
      verdict: 'rejected',
      carried: { session: 'b' },
    });
  });

  it('never replaces a verdict already in the session', () => {
    const f = contrast();
    const earlier = decide(sessionOf([f], 'a', FIRST), f, 'confirmed', FIRST);
    const mine = decide(sessionOf([f], 'b', SECOND), f, 'rejected', SECOND);
    const out = carryVerdicts(mine, [earlier], { now: SECOND });
    expect(out.session.verdicts[f.id]).toMatchObject({ verdict: 'rejected', source: 'live' });
    expect(out.session.verdicts[f.id]?.carried).toBeUndefined();
    expect(out.summary.carried).toBe(0);
  });

  it('keeps the first session and tester when a verdict is carried twice', () => {
    const f = contrast();
    const a = decide(sessionOf([f], 'a', FIRST, 'Sam'), f, 'confirmed', FIRST);
    const b = carryVerdicts(sessionOf([f], 'b', SECOND, 'Alex'), [a], { now: SECOND }).session;
    const c = carryVerdicts(sessionOf([f], 'c', THIRD, 'Kim'), [a, b], { now: THIRD }).session;
    expect(c.verdicts[f.id]).toMatchObject({
      decidedAt: FIRST.toISOString(),
      carried: { session: 'a', tester: 'Sam', carriedAt: THIRD.toISOString() },
    });
  });

  it('never carries to a finding that retest proved fixed', () => {
    const f = contrast();
    const a = decide(sessionOf([f], 'a', FIRST), f, 'confirmed', FIRST);
    const item: RetestItem = {
      previous: f,
      status: 'resolved',
      locatedBy: 'selector',
      currentFindingIds: [],
      checks: [],
      note: 'visual/contrast-text no longer fires.',
    };
    const out = carryVerdicts(sessionOf([f], 'b', SECOND), [a], {
      now: SECOND,
      retest: { items: [item] },
    });
    expect(out.summary.carried).toBe(0);
    const stillOpen = carryVerdicts(sessionOf([f], 'b', SECOND), [a], {
      now: SECOND,
      retest: { items: [{ ...item, status: 'still-open' }] },
    });
    expect(stillOpen.summary.carried).toBe(1);
  });

  it('carries only findings in scope', () => {
    const f = contrast();
    const other = contrast({ url: 'http://127.0.0.1:4173/other.html' });
    let a = sessionOf([f, other], 'a', FIRST);
    a = decide(decide(a, f, 'confirmed', FIRST), other, 'confirmed', FIRST);
    const scoped = createSession({
      result: scanResult([f, other]),
      reportPath: 'report.json',
      tester: 'Sam',
      pages: [url],
      now: SECOND,
      id: 'b',
    });
    const out = carryVerdicts(scoped, [a], { now: SECOND });
    expect(out.summary.carried).toBe(1);
    expect(out.session.verdicts[other.id]).toBeUndefined();
  });
});

describe('carried verdicts and group verdicts', () => {
  const page = (n: number) => `http://127.0.0.1:4173/p${n}.html`;
  const buttons = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      finding({
        ruleId: 'static/button-name',
        wcag: ['4.1.2'],
        url: page(i + 1),
        selector: `#hdr-${i + 1} > button`,
        evidence: { html: '<button class="icon-btn"><svg></svg></button>' },
        message: 'The button has no accessible name.',
      }),
    );

  it('without group carrying, keeps applied verdicts applied and a carried representative speaks only for itself', () => {
    const list = buttons(3);
    const [rep, second, third] = list as [Finding, Finding, Finding];
    const first = decideItem(sessionOf(list, 'a', FIRST), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'all',
      now: FIRST,
    }).session;
    // A fourth page shows the same button: a new instance nobody judged.
    const added = buttons(4)[3] as Finding;
    const { session } = carryVerdicts(sessionOf([...list, added], 'b', SECOND), [first], {
      now: SECOND,
      groups: false,
    });
    const key = instanceKey(rep);
    expect(session.groups).toBeUndefined();
    expect(session.verdicts[rep.id]?.group).toBeUndefined();
    expect(session.verdicts[second.id]).toMatchObject({
      verdict: 'confirmed',
      group: { key, applied: true },
      carried: { session: 'a' },
    });
    expect(session.verdicts[third.id]?.group).toEqual({ key, applied: true });
    // No group decision was carried: the new instance is queued on its own, not applied silently.
    const queue = buildQueue(session);
    const pending = queue.filter((q) => !q.verdict);
    expect(pending.map((q) => q.finding.id)).toEqual([added.id]);
    expect(pending[0]?.group?.role).toBe('member');
  });

  it('a new group decision replaces carried applied verdicts but keeps carried own ones', () => {
    const list = buttons(4);
    const [rep, second, third, fourth] = list as [Finding, Finding, Finding, Finding];
    // Earlier: the third was judged on its own, the others got the group verdict.
    let first = sessionOf(list, 'a', FIRST);
    first = decideItem(first, { findingId: third.id, verdict: 'rejected', now: FIRST }).session;
    first = decideItem(first, {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'all',
      now: FIRST,
    }).session;
    expect(first.verdicts[third.id]?.group?.applied).toBe(false);
    // Now the representative changed, so it is asked again, as the group's representative.
    const changedRep = finding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      url: page(1),
      selector: '#hdr-1 > button',
      evidence: { html: '<button class="icon-btn"><svg></svg></button>', data: { size: 16 } },
      message: 'The button has no accessible name.',
    });
    expect(changedRep.id).toBe(rep.id);
    const { session } = carryVerdicts(
      sessionOf([changedRep, second, third, fourth], 'b', SECOND),
      [first],
      { now: SECOND },
    );
    expect(session.verdicts[rep.id]).toBeUndefined();
    const q = buildQueue(session);
    expect(q.find((i) => i.finding.id === rep.id)?.group?.role).toBe('representative');
    // Skipping the representative leaves the carried verdicts alone: skip never spreads.
    const skipped = decideItem(session, { findingId: rep.id, verdict: 'skipped', now: THIRD });
    for (const f of [second, third, fourth]) {
      expect(skipped.session.verdicts[f.id]).toEqual(session.verdicts[f.id]);
    }
    const decided = decideItem(session, {
      findingId: rep.id,
      verdict: 'rejected',
      mode: 'all',
      now: THIRD,
    }).session;
    // The applied ones follow the new decision; the one judged on its own keeps its verdict.
    expect(decided.verdicts[second.id]).toMatchObject({ verdict: 'rejected' });
    expect(decided.verdicts[second.id]?.carried).toBeUndefined();
    expect(decided.verdicts[fourth.id]).toMatchObject({ verdict: 'rejected' });
    expect(decided.verdicts[third.id]).toMatchObject({
      verdict: 'rejected',
      carried: { session: 'a' },
    });
  });
});

describe('carrying group decisions (#177)', () => {
  const page = (n: number) => `http://127.0.0.1:4173/p${n}.html`;
  const html = '<button class="icon-btn"><svg></svg></button>';
  /** The same icon button with no name in the header of pages `from`..`to`. */
  const buttons = (
    to: number,
    from = 1,
    over: Record<number, Parameters<typeof finding>[0]> = {},
  ) =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const n = from + i;
      return finding({
        ruleId: 'static/button-name',
        wcag: ['4.1.2'],
        url: page(n),
        selector: `#hdr-${n} > button`,
        evidence: { html },
        message: 'The button has no accessible name.',
        ...over[n],
      });
    });
  /** The first session: the group of `list` judged once, for all its instances. */
  const judged = (list: Finding[], verdict: 'confirmed' | 'rejected' = 'confirmed') =>
    decideItem(sessionOf(list, 'a', FIRST), {
      findingId: (list[0] as Finding).id,
      verdict,
      note: 'Icon only.',
      mode: 'all',
      now: FIRST,
    }).session;

  it('applies the earlier group answer to new instances of the same problem, marked as carried', () => {
    const list = buttons(3);
    const rep = list[0] as Finding;
    const first = judged(list);
    // A fourth and a fifth page show the same button: instances nobody judged.
    const [added, added2] = buttons(5, 4) as [Finding, Finding];
    const { session, summary } = carryVerdicts(
      sessionOf([...list, added, added2], 'b', SECOND, 'Alex'),
      [first],
      { now: SECOND },
    );
    const key = instanceKey(rep);
    expect(summary).toMatchObject({ carried: 3, groups: 1, groupApplied: 2, askedAgain: 0 });
    expect(summary.sessions.map((x) => x.id)).toEqual(['a']);
    expect(session.groups?.[key]).toEqual({
      key,
      ruleId: 'static/button-name',
      representative: rep.id,
      verdict: 'confirmed',
      note: 'Icon only.',
      mode: 'all',
      members: [...list, added, added2].map((f) => f.id),
      spotChecks: [],
      decidedAt: FIRST.toISOString(),
      carried: { session: 'a', tester: 'Sam', carriedAt: SECOND.toISOString() },
    });
    expect(session.verdicts[added.id]).toEqual({
      findingId: added.id,
      verdict: 'confirmed',
      note: 'Icon only.',
      decidedAt: FIRST.toISOString(),
      timeSpentMs: 0,
      source: 'live',
      group: { key, applied: true },
      carried: { session: 'a', tester: 'Sam', carriedAt: SECOND.toISOString(), fromGroup: true },
    });
    expect(ReviewSessionSchema.safeParse(session).success).toBe(true);
    // A verdict never changes a finding.
    expect(session.findings).toEqual(sessionOf([...list, added, added2], 'b', SECOND).findings);

    // Nothing is asked; the group shows once, through its representative, with an undo.
    const queue = buildQueue(session);
    expect(queue.filter((q) => !q.verdict)).toEqual([]);
    expect(queue.map((q) => q.finding.id)).toEqual([rep.id]);
    const shown = toOverlayItem(one(queue), 1, 1, 0);
    expect(shown.reopen).toBe('group');
    expect(shown.verdict?.carried).toBe(
      'Agreed, carried from the review by Sam on 2026-12-04 (session a): nothing it depends on has changed.',
    );
    const v = session.verdicts[added.id];
    expect(v && describeCarried(v)).toBe(
      'Agreed, carried from a group answer in the review by Sam on 2026-12-04 (session a): it was given for every instance of this problem.',
    );
    expect(carriedFromGroupCount(session)).toBe(2);
    expect(carriedNotice(session)).toBe(
      '3 verdicts were carried from an earlier review because nothing they depend on has changed, so they are not asked again. Go back with Previous to see or change them. ' +
        "2 verdicts were filled in from group answers given in an earlier review for the same problem. Go back with Previous to the group's item to see the answer, change it, or ask the group again.",
    );

    // Counted as carried: out of review time and calibration, like every carried verdict.
    expect(sessionStats(session)).toMatchObject({ confirmed: 5, carried: 5, liveDecided: 0 });
    expect(sessionCalibration(session, '0.1.0', SECOND).answers).toEqual([]);
    const audit = renderAuditHtml(
      buildAuditReport(session, { name: 'clear-a11y', version: '0.1.0' }, SECOND),
    );
    expect(audit).toContain('carried from a group answer in the review by Sam on 2026-12-04');
  });

  it('keeps the representative of a later scan where the judged instance is gone', () => {
    const first = judged(buttons(3));
    const later = buttons(5, 2);
    const { session, summary } = carryVerdicts(sessionOf(later, 'b', SECOND), [first], {
      now: SECOND,
    });
    const key = instanceKey(later[0] as Finding);
    expect(summary).toMatchObject({ carried: 2, groups: 1, groupApplied: 2 });
    expect(session.groups?.[key]?.representative).toBe((later[0] as Finding).id);
    expect(later.every((f) => session.verdicts[f.id]?.verdict === 'confirmed')).toBe(true);
  });

  it('carries the origin through a second carry', () => {
    const first = judged(buttons(3));
    const second = carryVerdicts(sessionOf(buttons(4), 'b', SECOND, 'Alex'), [first], {
      now: SECOND,
    }).session;
    const { session } = carryVerdicts(sessionOf(buttons(5), 'c', THIRD, 'Kim'), [first, second], {
      now: THIRD,
    });
    const added = buttons(5)[4] as Finding;
    const fourth = buttons(4)[3] as Finding;
    const key = instanceKey(added);
    expect(session.groups?.[key]?.carried).toMatchObject({ session: 'a', tester: 'Sam' });
    expect(session.verdicts[added.id]?.carried).toMatchObject({ session: 'a', fromGroup: true });
    // Filled in from the group in the second session, carried on as such.
    expect(session.verdicts[fourth.id]?.carried).toMatchObject({ session: 'a', fromGroup: true });
  });

  it('does not carry a one-by-one or overruled decision, or one whose representative changed', () => {
    const list = buttons(4);
    const [rep, second] = list as [Finding, Finding];
    const added = buttons(5)[4] as Finding;
    const key = instanceKey(rep);
    const next = (s: ReviewSession, findings = [...list, added]) =>
      carryVerdicts(sessionOf(findings, 'b', SECOND), [s], { now: SECOND });

    const oneByOne = decideItem(sessionOf(list, 'a', FIRST), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'one-by-one',
      now: FIRST,
    }).session;
    expect(next(oneByOne).session.groups).toBeUndefined();
    expect(next(oneByOne).session.verdicts[added.id]).toBeUndefined();

    // A spot-check that disagreed withdrew the group answer: it is not carried either.
    let checked = decideItem(sessionOf(list, 'a', FIRST), {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'spot-check',
      now: FIRST,
      random: () => 0,
    }).session;
    const check = checked.groups?.[key]?.spotChecks[0] as string;
    checked = decideItem(checked, { findingId: check, verdict: 'rejected', now: FIRST }).session;
    expect(checked.groups?.[key]?.overruledBy).toBe(check);
    expect(next(checked).session.groups).toBeUndefined();
    expect(next(checked).session.verdicts[added.id]).toBeUndefined();

    // What the tester judged has changed since: the group is asked again.
    const changedRep = buttons(1, 1, {
      1: { evidence: { html, data: { size: 16 } } },
    })[0] as Finding;
    expect(changedRep.id).toBe(rep.id);
    const out = next(judged(list), [changedRep, second, added]);
    expect(out.session.groups).toBeUndefined();
    expect(out.summary.groups).toBe(0);
    expect(out.session.verdicts[added.id]).toBeUndefined();
  });

  it('does not carry a decision when a later verdict on its representative differs', () => {
    const list = buttons(3);
    const rep = list[0] as Finding;
    const first = judged(list);
    // A later review skipped the representative.
    const skipped = decide(sessionOf(list, 'b', SECOND), rep, 'skipped', SECOND);
    const added = buttons(4)[3] as Finding;
    const { session } = carryVerdicts(sessionOf([...list, added], 'c', THIRD), [first, skipped], {
      now: THIRD,
    });
    expect(session.groups).toBeUndefined();
    expect(session.verdicts[rep.id]).toBeUndefined();
    expect(session.verdicts[added.id]).toBeUndefined();
  });

  it('never replaces a verdict or a group decision already in the session', () => {
    const list = buttons(3);
    const rep = list[0] as Finding;
    const first = judged(list);
    const added = buttons(4)[3] as Finding;
    const own = decideItem(sessionOf([...list, added], 'b', SECOND), {
      findingId: rep.id,
      verdict: 'rejected',
      mode: 'all',
      now: SECOND,
    }).session;
    const { session, summary } = carryVerdicts(own, [first], { now: THIRD });
    expect(summary.groups).toBe(0);
    expect(session.groups?.[instanceKey(rep)]?.carried).toBeUndefined();
    expect(session.verdicts[added.id]).toMatchObject({ verdict: 'rejected' });
    expect(session.verdicts[added.id]?.carried).toBeUndefined();
  });

  it('asks changed instances as spot-checks, and a disagreeing one withdraws the carried answer', () => {
    const list = buttons(4);
    const [rep, second, third, fourth] = list as [Finding, Finding, Finding, Finding];
    const first = judged(list);
    const changedThird = buttons(3, 3, {
      3: { evidence: { html, data: { size: 16 } } },
    })[0] as Finding;
    expect(changedThird.id).toBe(third.id);
    const added = buttons(5)[4] as Finding;
    const { session, summary } = carryVerdicts(
      sessionOf([rep, second, changedThird, fourth, added], 'b', SECOND),
      [first],
      { now: SECOND },
    );
    const key = instanceKey(rep);
    expect(summary).toMatchObject({ askedAgain: 1, groups: 1, groupApplied: 1 });
    expect(session.groups?.[key]).toMatchObject({ mode: 'spot-check', spotChecks: [third.id] });
    expect(session.verdicts[third.id]).toBeUndefined();
    const queue = buildQueue(session);
    const pending = queue.filter((q) => !q.verdict);
    expect(pending.map((q) => q.finding.id)).toEqual([third.id]);
    expect(pending[0]?.group?.role).toBe('spot-check');
    expect(pending[0]?.earlier?.verdict).toBe('confirmed');

    // The same answer: kept.
    const agreed = decideItem(session, { findingId: third.id, verdict: 'confirmed', now: THIRD });
    expect(agreed.session.verdicts[added.id]?.carried?.fromGroup).toBe(true);
    // A different answer: every applied verdict of the group is withdrawn, carried ones included.
    const differs = decideItem(session, { findingId: third.id, verdict: 'rejected', now: THIRD });
    expect(differs.session.groups?.[key]).toMatchObject({
      mode: 'one-by-one',
      overruledBy: third.id,
    });
    for (const f of [second, fourth, added]) {
      expect(differs.session.verdicts[f.id]).toBeUndefined();
    }
  });

  it('lets the tester re-decide the group or undo the carried answer', () => {
    const list = buttons(3);
    const rep = list[0] as Finding;
    const added = buttons(4)[3] as Finding;
    const key = instanceKey(rep);
    const { session } = carryVerdicts(sessionOf([...list, added], 'b', SECOND), [judged(list)], {
      now: SECOND,
    });

    // Choosing again on the representative replaces the carried answer for every instance.
    const redecided = decideItem(session, {
      findingId: rep.id,
      verdict: 'rejected',
      mode: 'all',
      now: THIRD,
    }).session;
    expect(redecided.groups?.[key]?.carried).toBeUndefined();
    expect(redecided.verdicts[added.id]).toMatchObject({ verdict: 'rejected' });
    expect(redecided.verdicts[added.id]?.carried).toBeUndefined();

    // Undo: every carried verdict of the group is re-opened and the group is asked again.
    const undone = reopenCarriedGroup(session, key, THIRD);
    expect(undone.reopened).toBe(4);
    expect(undone.session.groups?.[key]).toBeUndefined();
    for (const f of [...list, added]) expect(undone.session.verdicts[f.id]).toBeUndefined();
    expect(undone.session.carry?.earlier[added.id]).toMatchObject({
      verdict: 'confirmed',
      session: 'a',
      reopened: true,
    });
    const queue = buildQueue(undone.session);
    const start = queue[startIndex(undone.session, queue)];
    expect(start?.finding.id).toBe(rep.id);
    expect(start?.group?.role).toBe('representative');
    expect(ReviewSessionSchema.safeParse(undone.session).success).toBe(true);
    // The same through the panel's "Ask the group again".
    const repItem = one(buildQueue(session));
    const viaPanel = reopenItem(session, repItem, THIRD);
    expect(viaPanel.session).toEqual(undone.session);
    expect(viaPanel.notice).toBe(
      "The carried group answer was undone: this problem's 4 instances are asked again, starting with this one.",
    );
    // A group decided in this session is not undone this way.
    expect(reopenCarriedGroup(redecided, key, THIRD).reopened).toBe(0);
    expect(reopenCarriedGroup(redecided, key, THIRD).session).toBe(redecided);

    // Re-opening every carried verdict drops the carried decision too.
    const all = reopenCarried(session, undefined, THIRD);
    expect(all.reopened).toBe(4);
    expect(all.session.groups?.[key]).toBeUndefined();
  });

  it('carries no group decision with groups: false', () => {
    const list = buttons(3);
    const added = buttons(4)[3] as Finding;
    const { session, summary } = carryVerdicts(
      sessionOf([...list, added], 'b', SECOND),
      [judged(list)],
      { now: SECOND, groups: false },
    );
    expect(summary).toMatchObject({ groups: 0, groupApplied: 0, carried: 3 });
    expect(session.groups).toBeUndefined();
    expect(session.verdicts[added.id]).toBeUndefined();
  });
});

describe('carried verdicts in stats, calibration, imports and the audit report', () => {
  const setup = () => {
    const a = contrast();
    const b = contrast({ selector: '#b', target: { selector: '#b', name: 'Total 42 euros' } });
    const first = decide(
      decide(sessionOf([a, b], 'a', FIRST), a, 'confirmed', FIRST),
      b,
      'rejected',
      FIRST,
    );
    let next = carryVerdicts(sessionOf([a, b], 'b', SECOND, 'Alex'), [first], {
      now: SECOND,
    }).session;
    // The tester changes their mind on b: a fresh verdict.
    next = decide(next, b, 'confirmed', SECOND);
    return { a, b, next };
  };

  it('counts carried verdicts apart and leaves them out of review time and calibration', () => {
    const { a, b, next } = setup();
    expect(next.verdicts[b.id]?.carried).toBeUndefined();
    const stats = sessionStats(next);
    expect(stats).toMatchObject({ confirmed: 2, carried: 1, liveDecided: 1, itemTimeMs: 4000 });
    expect(carriedCount(next)).toBe(1);
    const calibration = sessionCalibration(next, '0.1.0', SECOND);
    expect(calibration.answers.map((x) => x.findingId)).toEqual([b.id]);
    expect(calibration.answers.some((x) => x.findingId === a.id)).toBe(false);
  });

  it('marks carried verdicts in the audit report', () => {
    const { a, next } = setup();
    const audit = buildAuditReport(next, { name: 'clear-a11y', version: '0.1.0' }, SECOND);
    expect(audit.summary).toMatchObject({ confirmed: 2, carried: 1 });
    expect(audit.carriedFrom).toEqual([{ id: 'a', tester: 'Sam', createdAt: FIRST.toISOString() }]);
    expect(audit.confirmed.find((i) => i.finding.id === a.id)?.verdict?.carried?.session).toBe('a');
    const html = renderAuditHtml(audit);
    expect(html).toContain('carried from an earlier review');
    expect(html).toContain('<dt>Carried</dt>');
    expect(html).toContain('carried from the review by Sam on 2026-12-04');
  });

  it('lets a fresh answer from the HTML report replace a carried verdict', () => {
    const { a, next } = setup();
    const { session, summary } = importReportAnswers(
      next,
      { tool: 'clear-a11y', answers: [{ findingId: a.id, answer: 'yes' }] },
      THIRD,
    );
    expect(summary).toMatchObject({ imported: 1, replacedCarried: 1, keptLive: 0 });
    expect(session.verdicts[a.id]).toMatchObject({ verdict: 'rejected', source: 'import' });
    expect(session.verdicts[a.id]?.carried).toBeUndefined();
  });
});

describe('re-opening carried verdicts', () => {
  it('asks them again with the earlier verdict shown, and leaves fresh verdicts alone', () => {
    const a = contrast();
    const b = contrast({ selector: '#b', target: { selector: '#b', name: 'Total 42 euros' } });
    const first = decide(
      decide(sessionOf([a, b], 'a', FIRST), a, 'confirmed', FIRST, 'Grey.'),
      b,
      'rejected',
      FIRST,
    );
    let next = carryVerdicts(sessionOf([a, b], 'b', SECOND), [first], { now: SECOND }).session;
    next = decide(next, b, 'confirmed', SECOND);
    const { session, reopened } = reopenCarried(next, undefined, THIRD);
    expect(reopened).toBe(1);
    expect(session.verdicts[a.id]).toBeUndefined();
    expect(session.verdicts[b.id]).toMatchObject({ verdict: 'confirmed' });
    expect(session.carry?.earlier[a.id]).toEqual({
      verdict: 'confirmed',
      note: 'Grey.',
      decidedAt: FIRST.toISOString(),
      session: 'a',
      tester: 'Sam',
      changed: [],
      reopened: true,
    });
    expect(reopenCarried(session).reopened).toBe(0);
    // Only the ones asked for.
    expect(reopenCarried(next, [b.id]).reopened).toBe(0);
    expect(reopenCarried(next, [a.id]).reopened).toBe(1);
  });
});

/** The only item of a list (throws instead of a non-null assertion). */
const one = <T>(list: readonly T[]): T => {
  const [only] = list;
  if (only === undefined || list.length !== 1)
    throw new Error(`expected 1 item, got ${list.length}`);
  return only;
};

describe('what the tester sees', () => {
  it('says where a carried verdict came from, and why a question is asked again', () => {
    const a = contrast();
    const changed = contrast({
      evidence: {
        html: '<p id="total" class="sum">Total 42 euros</p>',
        data: { ratio: 3.4, foreground: '#888', background: '#fff' },
      },
    });
    const first = decide(sessionOf([a], 'a', FIRST), a, 'confirmed', FIRST, 'Grey.');
    const carried = carryVerdicts(sessionOf([a], 'b', SECOND), [first], { now: SECOND }).session;
    const shown = toOverlayItem(one(buildQueue(carried)), 1, 1, 0);
    expect(shown.verdict?.carried).toBe(
      'Agreed, carried from the review by Sam on 2026-12-04 (session a): nothing it depends on has changed.',
    );
    const verdict = carried.verdicts[a.id];
    expect(verdict && describeCarried(verdict)).toBe(shown.verdict?.carried);
    expect(carriedNotice(carried)).toMatch(
      /^1 verdict was carried from an earlier review .* Go back with Previous to see or change it\.$/,
    );

    const asked = carryVerdicts(sessionOf([changed], 'c', SECOND), [first], {
      now: SECOND,
    }).session;
    expect(toOverlayItem(one(buildQueue(asked)), 1, 1, 1).earlier).toBe(
      'Earlier verdict by Sam on 2026-12-04: Agreed. Asked again because the measured values changed. Note: Grey.',
    );
    const earlier = asked.carry?.earlier[a.id];
    if (!earlier) throw new Error('no earlier verdict');
    expect(describeEarlier({ ...earlier, reopened: true, changed: [] })).toBe(
      'Earlier verdict by Sam on 2026-12-04: Agreed. You re-opened it. Note: Grey.',
    );
    expect(carriedNotice(asked)).toBeUndefined();
  });
});

describe('finding earlier sessions', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-carry-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('reads sessions that share a page, newest first, and skips the rest', async () => {
    const f = contrast();
    const elsewhere = contrast({ url: 'http://127.0.0.1:4173/other.html' });
    await saveSession(join(root, 'old'), sessionOf([f], 'old', FIRST));
    await saveSession(join(root, 'newer'), sessionOf([f], 'newer', SECOND));
    await saveSession(join(root, 'other'), sessionOf([elsewhere], 'other', SECOND));
    const current = sessionOf([f], 'now', THIRD);
    await saveSession(join(root, 'now'), current);
    const found = await findEarlierSessions(root, current);
    expect(found.sessions.map((s) => s.id)).toEqual(['newer', 'old']);
    expect(found.unreadable).toEqual([]);
    expect((await findEarlierSessions(join(root, 'missing'), current)).sessions).toEqual([]);
  });
});
