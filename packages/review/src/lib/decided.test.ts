import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Finding } from '@clear-a11y/core';
import { decidedVerdicts, loggedIssues, reviewsScan } from './decided.js';
import { applyGroupVerdict, applySpotCheck } from './groups.js';
import { reviewGroups } from './queue.js';
import type { ReviewSession } from './schema.js';
import { addManualFinding, applyVerdict, createSession } from './session.js';
import { createManualFinding } from './manual.js';
import { findReportSessions, saveSession } from './store.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const LATER = new Date('2026-12-20T11:00:00.000Z');
const page = (n: number) => `http://127.0.0.1:4173/p${n}.html`;

/** The same icon button, with no accessible name, in the header of `pages` pages. */
const headerButtons = (pages: number) =>
  Array.from({ length: pages }, (_, i) =>
    finding({
      ruleId: 'static/button-name',
      wcag: ['4.1.2'],
      url: page(i + 1),
      selector: `#hdr-${i + 1} > button`,
      evidence: { html: '<button class="icon-btn"><svg></svg></button>' },
      message: 'The button has no accessible name.',
    }),
  );

const sessionOf = (findings: Finding[], id = 's1', now = NOW): ReviewSession =>
  createSession({
    result: scanResult(findings),
    reportPath: 'report.json',
    tester: 'Sam',
    now,
    id,
  });

const firstGroup = (s: ReviewSession) => {
  const [group] = reviewGroups(s);
  if (!group) throw new Error('no group');
  return group;
};

describe('decidedVerdicts', () => {
  it('lists confirmed and rejected verdicts on the findings given, never skips', () => {
    const [a, b, c] = [
      finding({ selector: '#a' }),
      finding({ selector: '#b' }),
      finding({ selector: '#c' }),
    ] as [Finding, Finding, Finding];
    let s = sessionOf([a, b, c]);
    s = applyVerdict(s, { findingId: a.id, verdict: 'confirmed', now: NOW });
    s = applyVerdict(s, { findingId: b.id, verdict: 'rejected', now: NOW });
    s = applyVerdict(s, { findingId: c.id, verdict: 'skipped', now: NOW });
    const out = decidedVerdicts(s, [a, b, c, finding({ selector: '#new' })]);
    expect(out.session).toBe('s1');
    expect(out.verdicts).toEqual({
      [a.id]: { verdict: 'confirmed', decidedAt: NOW.toISOString() },
      [b.id]: { verdict: 'rejected', decidedAt: NOW.toISOString() },
    });
    expect(out.changed).toEqual([]);
  });

  it('does not use a verdict when the finding changed since the session saw it', () => {
    const before = finding({ selector: '#a', evidence: { html: '<button class="x"></button>' } });
    const after = finding({ selector: '#a', evidence: { html: '<button class="y"></button>' } });
    expect(after.id).toBe(before.id);
    const s = applyVerdict(sessionOf([before]), {
      findingId: before.id,
      verdict: 'rejected',
      now: NOW,
    });
    const out = decidedVerdicts(s, [after]);
    expect(out.verdicts).toEqual({});
    expect(out.changed).toEqual([after.id]);
  });

  it('says when one group decision covered every instance', () => {
    const list = headerButtons(5);
    const s0 = sessionOf(list);
    const group = firstGroup(s0);
    let { session } = applyGroupVerdict(s0, group, {
      findingId: (list[0] as Finding).id,
      verdict: 'confirmed',
      mode: 'spot-check',
      now: NOW,
      random: () => 0.999,
    });
    const decision = session.groups?.[group.key];
    if (!decision) throw new Error('no decision');
    expect(decision.spotChecks).toHaveLength(2);
    for (const id of decision.spotChecks)
      session = applySpotCheck(session, decision, {
        findingId: id,
        verdict: 'confirmed',
        now: NOW,
      }).session;
    const out = decidedVerdicts(session, list);
    expect(Object.keys(out.verdicts)).toHaveLength(5);
    for (const f of list)
      expect(out.verdicts[f.id]).toEqual({
        verdict: 'confirmed',
        decidedAt: NOW.toISOString(),
        group: { key: group.key, instances: 5, spotChecks: 2 },
      });
  });

  it('gives no group claim when the group is judged one by one or a spot-check overruled it', () => {
    const list = headerButtons(4);
    const s0 = sessionOf(list);
    const group = firstGroup(s0);
    const one = applyGroupVerdict(s0, group, {
      findingId: (list[0] as Finding).id,
      verdict: 'confirmed',
      mode: 'one-by-one',
      now: NOW,
    }).session;
    expect(decidedVerdicts(one, list).verdicts).toEqual({
      [(list[0] as Finding).id]: { verdict: 'confirmed', decidedAt: NOW.toISOString() },
    });

    const spot = applyGroupVerdict(s0, group, {
      findingId: (list[0] as Finding).id,
      verdict: 'confirmed',
      mode: 'spot-check',
      now: NOW,
      random: () => 0.999,
    }).session;
    const decision = spot.groups?.[group.key];
    if (!decision) throw new Error('no decision');
    const checked = decision.spotChecks[0] as string;
    const overruled = applySpotCheck(spot, decision, {
      findingId: checked,
      verdict: 'rejected',
      now: LATER,
    }).session;
    const out = decidedVerdicts(overruled, list);
    expect(Object.values(out.verdicts).some((v) => v.group)).toBe(false);
    expect(out.verdicts[checked]?.verdict).toBe('rejected');
  });
});

describe('findReportSessions', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'review-report-sessions-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('finds sessions of the same scan, the most recently saved first', async () => {
    const f = finding({ url: page(1) });
    const older = sessionOf([f], 'older', NOW);
    const newer = { ...sessionOf([f], 'newer', NOW), updatedAt: LATER.toISOString() };
    const other = sessionOf([finding({ url: page(2) })], 'other', LATER);
    const otherScan = {
      ...sessionOf([f], 'other-scan', LATER),
      source: { ...older.source, scannedAt: '2026-12-02T00:00:00.000Z' },
    };
    for (const s of [older, newer, other, otherScan]) await saveSession(join(root, s.id), s);
    const scan = scanResult([f]);
    const found = await findReportSessions([root, join(root, 'missing'), root], scan);
    expect(found.sessions.map((s) => s.session.id)).toEqual(['newer', 'older']);
    expect(found.sessions[0]?.dir).toBe(join(root, 'newer'));
    expect(found.unreadable).toEqual([]);
  });
});

describe('loggedIssues (#182: ticket export files them)', () => {
  const f = finding({ url: page(1) });
  const withIssue = () =>
    addManualFinding(
      sessionOf([f]),
      createManualFinding({
        page: { url: page(1), state: 'default', viewport: 'desktop' },
        selector: '#more',
        sc: '2.4.4',
        note: 'The link text "More" does not say where it goes.',
        tester: 'Sam',
        now: NOW,
      }),
    );

  it('returns the issues a tester logged when the session reviewed the scan', () => {
    const session = withIssue();
    const scan = scanResult([f]);
    expect(reviewsScan(session, scan)).toBe(true);
    // The order of the targets does not matter.
    expect(reviewsScan(session, { ...scan, targets: [...scan.targets].reverse() })).toBe(true);
    const out = loggedIssues(session, scan);
    expect(out.session).toBe('s1');
    expect(out.otherScan).toBe(0);
    expect(out.findings.map((x) => [x.ruleId, x.target.selector, x.message])).toEqual([
      ['human/manual', '#more', 'The link text "More" does not say where it goes.'],
    ]);
    // A copy: the session is never changed.
    out.findings.pop();
    expect(session.manual).toHaveLength(1);
  });

  it('leaves them out for another scan, and counts them', () => {
    const session = withIssue();
    const later = { ...scanResult([f]), finishedAt: '2026-12-21T00:00:00.000Z' };
    expect(reviewsScan(session, later)).toBe(false);
    expect(loggedIssues(session, later)).toEqual({ session: 's1', findings: [], otherScan: 1 });
    const moreTargets = { ...scanResult([f]), targets: [page(1), page(2)] };
    expect(reviewsScan(session, moreTargets)).toBe(false);
  });

  it('has nothing for a session without logged issues', () => {
    expect(loggedIssues(sessionOf([f]), scanResult([f]))).toEqual({
      session: 's1',
      findings: [],
      otherScan: 0,
    });
  });
});
