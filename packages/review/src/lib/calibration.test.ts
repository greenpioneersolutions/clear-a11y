import { instanceKey, type Finding } from '@clear-a11y/core';
import { calibrationChanges, sessionCalibration } from './calibration.js';
import { carryVerdicts } from './carry.js';
import { decideItem } from './groups.js';
import type { ReviewSession } from './schema.js';
import { applyVerdict, createSession } from './session.js';
import { finding, scanResult } from '../../test/data.js';

const FIRST = new Date('2026-12-04T10:00:00.000Z');
const NOW = new Date('2026-12-20T10:00:00.000Z');
const LATER = new Date('2026-12-20T10:05:00.000Z');
const SCAN = '7df2267d-02f1-448d-8809-21225436fc7a';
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

const sessionOf = (findings: Finding[], id = 'cal-session', now = NOW): ReviewSession =>
  createSession({
    result: scanResult(findings),
    reportPath: 'report.json',
    tester: 'Sam Tester',
    now,
    id,
  });

const ids = (list: readonly { findingId: string }[]) => list.map((a) => a.findingId).sort();

/** Always picks the last remaining candidate: a fixed shuffle for tests. */
const fixedRandom = () => 0.999;

describe('calibrationChanges', () => {
  it('stores new verdicts once and changed verdicts again', () => {
    const a = finding({ tier: 'needs-review', url: page(1), selector: '#a' });
    const b = finding({ tier: 'needs-review', url: page(1), selector: '#b' });
    const start = sessionOf([a, b]);
    const one = applyVerdict(start, { findingId: a.id, verdict: 'confirmed', now: NOW });
    const first = calibrationChanges(start, one, SCAN, '0.1.0');
    expect(first.withdrawn).toEqual([]);
    expect(first.save).toEqual([
      expect.objectContaining({
        findingId: a.id,
        scanId: SCAN,
        answer: 'no',
        verdict: 'confirmed',
        answeredAt: NOW.toISOString(),
        appVersion: '0.1.0',
      }),
    ]);
    // Saving again without a change stores nothing.
    expect(calibrationChanges(one, one, SCAN, '0.1.0')).toEqual({ save: [], withdrawn: [] });
    // Changing the verdict stores it again.
    const two = applyVerdict(one, { findingId: a.id, verdict: 'rejected', now: LATER });
    expect(calibrationChanges(one, two, SCAN, '0.1.0').save).toEqual([
      expect.objectContaining({ findingId: a.id, answer: 'yes', verdict: 'rejected' }),
    ]);
  });

  it('marks answers copied from a group decision with the instance key', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const start = sessionOf(list);
    const { session } = decideItem(start, { findingId: rep.id, verdict: 'confirmed', now: NOW });
    const { save } = calibrationChanges(start, session, SCAN, '0.1.0');
    expect(save).toHaveLength(3);
    expect(save.find((a) => a.findingId === rep.id)?.appliedFromGroup).toBeUndefined();
    expect(save.filter((a) => a.appliedFromGroup === instanceKey(rep))).toHaveLength(2);
  });

  it('withdraws the applied answers when a spot-check disagrees', () => {
    const list = headerButtons(5);
    const rep = list[0] as Finding;
    const start = sessionOf(list);
    const decided = decideItem(start, {
      findingId: rep.id,
      verdict: 'confirmed',
      mode: 'spot-check',
      random: fixedRandom,
      now: NOW,
    }).session;
    const stored = calibrationChanges(start, decided, SCAN, '0.1.0').save;
    const check = decided.groups?.[instanceKey(rep)]?.spotChecks[0] as string;
    const overruled = decideItem(decided, {
      findingId: check,
      verdict: 'rejected',
      now: LATER,
    }).session;

    const { save, withdrawn } = calibrationChanges(decided, overruled, SCAN, '0.1.0');
    // The spot-check is stored; the two answers copied from the group are withdrawn.
    expect(ids(save)).toEqual([check]);
    expect(withdrawn).toHaveLength(2);
    expect(withdrawn.every((a) => a.appliedFromGroup === instanceKey(rep))).toBe(true);
    // Each withdrawn answer is exactly the one stored before, so a store can match it.
    for (const w of withdrawn) {
      expect(stored.find((a) => a.findingId === w.findingId)).toEqual(w);
    }
    // What is left matches the session's own calibration export.
    const gone = new Set(ids(withdrawn));
    const left = [...stored.filter((a) => !gone.has(a.findingId)), ...save];
    expect(ids(left)).toEqual(ids(sessionCalibration(overruled, '0.1.0', LATER).answers));
  });

  it('withdraws the applied answers when the representative is skipped', () => {
    const list = headerButtons(3);
    const rep = list[0] as Finding;
    const start = sessionOf(list);
    const all = decideItem(start, { findingId: rep.id, verdict: 'confirmed', now: NOW }).session;
    const skipped = decideItem(all, {
      findingId: rep.id,
      verdict: 'skipped',
      now: LATER,
    }).session;
    const { save, withdrawn } = calibrationChanges(all, skipped, SCAN, '0.1.0');
    expect(save).toEqual([expect.objectContaining({ findingId: rep.id, answer: 'skip' })]);
    expect(ids(withdrawn)).toEqual(
      list
        .slice(1)
        .map((f) => f.id)
        .sort(),
    );
  });

  it('never stores or withdraws verdicts carried from an earlier session', () => {
    const f = finding({ tier: 'needs-review', url: page(1), selector: '#total' });
    const earlier = applyVerdict(sessionOf([f], 'earlier', FIRST), {
      findingId: f.id,
      verdict: 'confirmed',
      now: FIRST,
    });
    const start = sessionOf([f], 'later', NOW);
    const carried = carryVerdicts(start, [earlier], { now: NOW }).session;
    expect(carried.verdicts[f.id]?.carried).toBeDefined();
    expect(calibrationChanges(start, carried, SCAN, '0.1.0')).toEqual({ save: [], withdrawn: [] });
    // Changing a carried verdict makes it this session's own: it is stored.
    const changed = applyVerdict(carried, { findingId: f.id, verdict: 'rejected', now: LATER });
    expect(changed.verdicts[f.id]?.carried).toBeUndefined();
    expect(calibrationChanges(carried, changed, SCAN, '0.1.0')).toEqual({
      save: [expect.objectContaining({ findingId: f.id, verdict: 'rejected' })],
      withdrawn: [],
    });
  });
});
