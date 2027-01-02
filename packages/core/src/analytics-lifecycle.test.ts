import { describe, expect, it } from 'vitest';
import type { Tier } from './finding.js';
import {
  LIFECYCLE_MAX_TREND_WEEKS,
  computeLifecycle,
  median,
  weekStartUtc,
  type LifecycleRun,
} from './analytics-lifecycle.js';

const run = (over: Partial<LifecycleRun> & Pick<LifecycleRun, 'timestamp'>): LifecycleRun => ({
  runId: over.timestamp,
  repo: 'acme/web',
  target: 'url',
  source: 'cli',
  scope: 'full',
  truncated: false,
  findings: [],
  ...over,
});
const f = (id: string, tier: Tier = 'violation', page?: string) => ({
  id,
  ruleId: `r/${id}`,
  tier,
  ...(page ? { page } : {}),
});
const DAY = 86_400_000;
const T1 = '2026-11-02T10:00:00.000Z';
const T2 = '2026-11-04T10:00:00.000Z';

describe('computeLifecycle', () => {
  it('marks a finding fixed by a later full run and records time to fix', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2 }),
    ]);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({
      id: 'a',
      status: 'fixed',
      fixedAt: T2,
      firstSeen: T1,
      timeToFixMs: 2 * DAY,
      reopened: 0,
    });
    expect(r.summary.open.total).toBe(0);
  });

  it('keeps a finding open when a partial run without pages misses it', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2, scope: 'partial' }),
    ]);
    expect(r.findings[0]?.status).toBe('open');
  });

  it('fixes on a partial run only when its pages include the finding page hash', () => {
    const base = run({ timestamp: T1, findings: [f('a', 'violation', 'p1')] });
    const covered = computeLifecycle([
      base,
      run({ timestamp: T2, scope: 'partial', pages: ['p1'] }),
    ]);
    expect(covered.findings[0]?.status).toBe('fixed');
    const other = computeLifecycle([base, run({ timestamp: T2, scope: 'partial', pages: ['p2'] })]);
    expect(other.findings[0]?.status).toBe('open');
  });

  it('keeps a finding open when the full run is truncated', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2, truncated: true }),
    ]);
    expect(r.findings[0]?.status).toBe('open');
  });

  it('fixes via retestFixed even on a partial run', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a'), f('b')] }),
      run({ timestamp: T2, source: 'retest', scope: 'partial', retestFixed: ['a'] }),
    ]);
    const byId = Object.fromEntries(r.findings.map((x) => [x.id, x.status]));
    expect(byId).toEqual({ a: 'fixed', b: 'open' });
  });

  it('reopens a fixed finding that is seen again', () => {
    const T3 = '2026-11-06T10:00:00.000Z';
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2 }),
      run({ timestamp: T3, findings: [f('a')] }),
    ]);
    expect(r.findings[0]).toMatchObject({ status: 'open', reopened: 1, lastSeen: T3 });
    expect(r.findings[0]).not.toHaveProperty('fixedAt');
    expect(r.findings[0]).not.toHaveProperty('timeToFixMs');
    expect(r.summary.reopenedInWindow).toBe(1);
    expect(r.summary.open.total).toBe(1);
  });

  it('ignores fix and desktop sources entirely', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2, source: 'fix' }),
      run({ timestamp: '2026-11-05T10:00:00.000Z', source: 'desktop', findings: [f('z')] }),
    ]);
    expect(r.findings.map((x) => [x.id, x.status])).toEqual([['a', 'open']]);
    expect(r.trend[0]?.runs).toBe(1);
  });

  it('lets mcp runs move the lifecycle but not extension runs (ADR 0031)', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a'), f('b')] }),
      run({ timestamp: T2, source: 'extension', findings: [f('b')] }),
      run({ timestamp: '2026-11-05T10:00:00.000Z', source: 'extension', findings: [f('z')] }),
    ]);
    // A full extension run without `a` doesn't fix it, and `z` it reported isn't tracked.
    expect(r.findings.map((x) => [x.id, x.status])).toEqual([
      ['a', 'open'],
      ['b', 'open'],
    ]);
    const mcp = computeLifecycle([
      run({ timestamp: T1, findings: [f('a'), f('b')] }),
      run({ timestamp: T2, source: 'mcp', findings: [f('b')] }),
    ]);
    expect(Object.fromEntries(mcp.findings.map((x) => [x.id, x.status]))).toEqual({
      a: 'fixed',
      b: 'open',
    });
  });

  it('treats repos, including null, as separate streams', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, repo: 'acme/a', findings: [f('x')] }),
      run({ timestamp: T1, repo: 'acme/b', findings: [f('x')] }),
      run({ timestamp: T1, repo: null, findings: [f('x')] }),
      run({ timestamp: T2, repo: 'acme/a' }),
    ]);
    const byRepo = Object.fromEntries(r.findings.map((x) => [String(x.repo), x.status]));
    expect(byRepo).toEqual({ 'acme/a': 'fixed', 'acme/b': 'open', null: 'open' });
    // open first, then repo with null last
    expect(r.findings.map((x) => x.repo)).toEqual(['acme/b', null, 'acme/a']);
  });

  it('keeps URL and repo scans of one repo as separate streams', () => {
    const urlFirst = computeLifecycle([
      run({ timestamp: T1, target: 'url', findings: [f('a')] }),
      run({ timestamp: T2, target: 'repo' }),
    ]);
    expect(urlFirst.findings.map((x) => [x.id, x.target, x.status])).toEqual([
      ['a', 'url', 'open'],
    ]);
    const repoFirst = computeLifecycle([
      run({ timestamp: T1, target: 'repo', findings: [f('a')] }),
      run({ timestamp: T2, target: 'url' }),
    ]);
    expect(repoFirst.findings.map((x) => [x.id, x.target, x.status])).toEqual([
      ['a', 'repo', 'open'],
    ]);
    // The same id in both streams is two findings; a full run of one target fixes only its own.
    const both = computeLifecycle([
      run({ timestamp: T1, target: 'url', findings: [f('a')] }),
      run({ timestamp: T1, target: 'repo', findings: [f('a')] }),
      run({ timestamp: T2, target: 'repo' }),
    ]);
    expect(both.findings.map((x) => [x.target, x.status])).toEqual([
      ['url', 'open'],
      ['repo', 'fixed'],
    ]);
  });

  describe('opt-in family findings', () => {
    const ai = (id: string, page?: string) => ({ ...f(id, 'likely', page), ruleId: `ai/${id}` });
    const pdf = (id: string) => ({ ...f(id), ruleId: `pdf/${id}` });
    const persona = (id: string) => ({ ...f(id, 'likely'), ruleId: `persona/${id}` });

    it('AI findings stay open when a full run had no AI provider on', () => {
      for (const optIn of [undefined, [], ['pdf', 'persona'] as const]) {
        const r = computeLifecycle([
          run({ timestamp: T1, optIn: ['ai'], findings: [ai('a'), f('b')] }),
          run({ timestamp: T2, ...(optIn === undefined ? {} : { optIn }) }),
        ]);
        const byId = Object.fromEntries(r.findings.map((x) => [x.id, x.status]));
        expect(byId).toEqual({ a: 'open', b: 'fixed' });
      }
    });

    it('AI findings are fixed by a full run, or a run covering their page, with AI on', () => {
      const full = computeLifecycle([
        run({ timestamp: T1, optIn: ['ai'], findings: [ai('a')] }),
        run({ timestamp: T2, optIn: ['ai'] }),
      ]);
      expect(full.findings[0]?.status).toBe('fixed');
      const paged = (optIn: LifecycleRun['optIn']) =>
        computeLifecycle([
          run({ timestamp: T1, optIn: ['ai'], findings: [ai('a', 'p1')] }),
          run({ timestamp: T2, scope: 'partial', pages: ['p1'], ...(optIn ? { optIn } : {}) }),
        ]).findings[0]?.status;
      expect(paged(['ai'])).toBe('fixed');
      expect(paged([])).toBe('open');
      expect(paged(undefined)).toBe('open');
    });

    it('PDF findings need a run with PDF checks on', () => {
      const after = (optIn: LifecycleRun['optIn']) =>
        computeLifecycle([
          run({ timestamp: T1, optIn: ['pdf'], findings: [pdf('untagged')] }),
          run({ timestamp: T2, ...(optIn ? { optIn } : {}) }),
        ]).findings[0]?.status;
      expect(after(undefined)).toBe('open');
      expect(after(['ai'])).toBe('open');
      expect(after(['pdf'])).toBe('fixed');
    });

    it('persona findings need a run with persona tasks on', () => {
      const after = (optIn: LifecycleRun['optIn']) =>
        computeLifecycle([
          run({ timestamp: T1, optIn: ['persona'], findings: [persona('task-blocked')] }),
          run({ timestamp: T2, ...(optIn ? { optIn } : {}) }),
        ]).findings[0]?.status;
      expect(after(undefined)).toBe('open');
      expect(after(['ai', 'pdf'])).toBe('open');
      expect(after(['persona'])).toBe('fixed');
    });

    it('flash findings need a run with visual.flash on; other visual findings do not', () => {
      const after = (optIn: LifecycleRun['optIn']) =>
        computeLifecycle([
          run({
            timestamp: T1,
            optIn: ['flash'],
            findings: [
              { ...f('flash'), ruleId: 'visual/flash-threshold' },
              { ...f('reflow'), ruleId: 'visual/reflow' },
            ],
          }),
          run({ timestamp: T2, ...(optIn ? { optIn } : {}) }),
        ]).findings.reduce<Record<string, string>>((m, x) => ({ ...m, [x.id]: x.status }), {});
      expect(after(undefined)).toEqual({ flash: 'open', reflow: 'fixed' });
      expect(after(['ocr'])).toEqual({ flash: 'open', reflow: 'fixed' });
      expect(after(['flash'])).toEqual({ flash: 'fixed', reflow: 'fixed' });
    });

    it('are still fixed by a retest that lists them, families on or not', () => {
      const r = computeLifecycle([
        run({ timestamp: T1, optIn: ['ai', 'pdf'], findings: [ai('a'), pdf('b')] }),
        run({ timestamp: T2, source: 'retest', scope: 'partial', retestFixed: ['a', 'b'] }),
      ]);
      expect(r.findings.map((x) => x.status)).toEqual(['fixed', 'fixed']);
    });
  });

  it('applies since/until to transitions and reports state at until', () => {
    const r = computeLifecycle(
      [
        run({ timestamp: '2026-11-01T00:00:00.000Z', findings: [f('a')] }),
        run({ timestamp: '2026-11-10T00:00:00.000Z' }),
        run({ timestamp: '2026-11-20T00:00:00.000Z', findings: [f('b')] }),
        run({ timestamp: '2026-12-01T00:00:00.000Z' }),
      ],
      { since: '2026-11-05T00:00:00.000Z', until: '2026-11-25T00:00:00.000Z' },
    );
    expect(r.window).toEqual({
      since: '2026-11-05T00:00:00.000Z',
      until: '2026-11-25T00:00:00.000Z',
    });
    expect(r.summary.newInWindow).toBe(1);
    expect(r.summary.fixedInWindow).toBe(1);
    expect(r.summary.reopenedInWindow).toBe(0);
    expect(r.summary.open).toEqual({ violation: 1, likely: 0, 'needs-review': 0, total: 1 });
    expect(r.summary.timeToFix.count).toBe(1);
    expect(r.summary.timeToFix.medianMs).toBe(9 * DAY);
    expect(r.summary.timeToFix.byTier.violation).toEqual({ count: 1, medianMs: 9 * DAY });
    expect(r.summary.timeToFix.byTier.likely).toEqual({ count: 0, medianMs: null });
    expect(r.findings.find((x) => x.id === 'b')?.status).toBe('open');
  });

  it('moves the open count between tiers when a finding changes tier', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a', 'likely'), f('b', 'violation')] }),
      run({ timestamp: T2, findings: [f('a', 'violation'), f('b', 'violation')] }),
    ]);
    expect(r.summary.open).toEqual({ violation: 2, likely: 0, 'needs-review': 0, total: 2 });
    expect(r.findings.find((x) => x.id === 'a')?.tier).toBe('violation');
    expect(r.summary.newInWindow).toBe(2);
  });

  it('builds a weekly trend with Monday week starts', () => {
    const r = computeLifecycle([
      run({ timestamp: '2026-11-30T10:00:00.000Z', findings: [f('a'), f('b', 'likely')] }),
      run({ timestamp: '2026-12-02T10:00:00.000Z', findings: [f('a')] }),
      run({ timestamp: '2026-12-08T10:00:00.000Z', findings: [f('a'), f('c', 'needs-review')] }),
    ]);
    expect(r.trend).toEqual([
      {
        weekStart: '2026-11-30T00:00:00.000Z',
        runs: 2,
        new: 2,
        fixed: 1,
        reopened: 0,
        open: { violation: 1, likely: 0, 'needs-review': 0, total: 1 },
      },
      {
        weekStart: '2026-12-07T00:00:00.000Z',
        runs: 1,
        new: 1,
        fixed: 0,
        reopened: 0,
        open: { violation: 1, likely: 0, 'needs-review': 1, total: 2 },
      },
    ]);
  });

  it('fills empty weeks with the carried-over open totals', () => {
    const r = computeLifecycle([
      run({ timestamp: '2026-11-30T10:00:00.000Z', findings: [f('a')] }),
      run({ timestamp: '2026-12-14T10:00:00.000Z', findings: [f('a')] }),
    ]);
    expect(r.trend.map((p) => p.weekStart)).toEqual([
      '2026-11-30T00:00:00.000Z',
      '2026-12-07T00:00:00.000Z',
      '2026-12-14T00:00:00.000Z',
    ]);
    expect(r.trend[1]).toMatchObject({
      runs: 0,
      new: 0,
      fixed: 0,
      reopened: 0,
      open: { violation: 1, likely: 0, 'needs-review': 0, total: 1 },
    });
  });

  it('trims the trend to the last 104 weeks', () => {
    const r = computeLifecycle([
      run({ timestamp: '2020-01-06T10:00:00.000Z', findings: [f('a')] }),
      run({ timestamp: '2026-12-07T10:00:00.000Z', findings: [f('a')] }),
    ]);
    expect(LIFECYCLE_MAX_TREND_WEEKS).toBe(104);
    expect(r.trend).toHaveLength(104);
    expect(r.trend[103]?.weekStart).toBe('2026-12-07T00:00:00.000Z');
    expect(r.trend[0]?.weekStart).toBe(
      new Date(Date.UTC(2026, 11, 7) - 103 * 7 * DAY).toISOString(),
    );
    expect(r.trend[0]?.open.total).toBe(1);
  });

  it('is stable for equal timestamps and independent of input order', () => {
    const runs = [
      run({ runId: 'r1', timestamp: T1, findings: [f('a'), f('b', 'likely')] }),
      run({ runId: 'r2', timestamp: T1, findings: [f('a')] }),
      run({ runId: 'r3', timestamp: T2, findings: [f('a'), f('c')] }),
    ];
    const expected = computeLifecycle(runs);
    expect(computeLifecycle([runs[2], runs[0], runs[1]] as LifecycleRun[])).toEqual(expected);
    expect(computeLifecycle([...runs].reverse())).toEqual(expected);
    // r1 sorts before r2 at the same instant, so b is fixed by r2 (full scope)
    expect(expected.findings.find((x) => x.id === 'b')?.status).toBe('fixed');
  });

  it('returns zeros for empty input', () => {
    const r = computeLifecycle([]);
    expect(r.window).toEqual({});
    expect(r.summary.open).toEqual({ violation: 0, likely: 0, 'needs-review': 0, total: 0 });
    expect(r.summary.newInWindow).toBe(0);
    expect(r.summary.fixedInWindow).toBe(0);
    expect(r.summary.reopenedInWindow).toBe(0);
    expect(r.summary.timeToFix.count).toBe(0);
    expect(r.summary.timeToFix.medianMs).toBeNull();
    expect(r.trend).toEqual([]);
    expect(r.findings).toEqual([]);
  });
});

describe('computeLifecycle: rules that could not judge a page (ADR 0026 Amendment 2)', () => {
  const lang = (id: string, page?: string) => ({
    id,
    ruleId: 'at/page-language-mismatch',
    tier: 'needs-review' as const,
    ...(page ? { page } : {}),
  });
  const contrast = (id: string, page?: string) => ({
    id,
    ruleId: 'visual/contrast',
    tier: 'violation' as const,
    ...(page ? { page } : {}),
  });
  const statusById = (runs: LifecycleRun[]) =>
    Object.fromEntries(computeLifecycle(runs).findings.map((x) => [x.id, x.status]));

  it('a full run does not fix a finding whose rule could not judge its page, but fixes other rules there', () => {
    const before = run({
      timestamp: T1,
      pages: ['p1', 'p2'],
      findings: [lang('lang-p1', 'p1'), contrast('contrast-p1', 'p1'), lang('lang-p2', 'p2')],
    });
    const after = run({
      timestamp: T2,
      pages: ['p1', 'p2'],
      unchecked: [{ ruleId: 'at/page-language-mismatch', page: 'p1' }],
    });
    expect(statusById([before, after])).toEqual({
      'lang-p1': 'open',
      'contrast-p1': 'fixed',
      // The same rule on a page it could judge.
      'lang-p2': 'fixed',
    });
  });

  it('does the same for a partial run that fixes through page hashes', () => {
    const before = run({
      timestamp: T1,
      scope: 'partial',
      pages: ['p1'],
      findings: [lang('lang', 'p1'), contrast('contrast', 'p1')],
    });
    const after = run({
      timestamp: T2,
      scope: 'partial',
      pages: ['p1'],
      unchecked: [{ ruleId: 'at/page-language-mismatch', page: 'p1' }],
    });
    expect(statusById([before, after])).toEqual({ lang: 'open', contrast: 'fixed' });
  });

  it('an entry without a page blocks the rule on every page; a finding without a page hash matches any entry of its rule', () => {
    const before = run({
      timestamp: T1,
      findings: [lang('lang-hashed', 'p1'), lang('lang-unhashed'), contrast('contrast')],
    });
    expect(
      statusById([
        before,
        run({ timestamp: T2, unchecked: [{ ruleId: 'at/page-language-mismatch' }] }),
      ]),
    ).toEqual({ 'lang-hashed': 'open', 'lang-unhashed': 'open', contrast: 'fixed' });
    expect(
      statusById([
        before,
        run({
          timestamp: T2,
          pages: ['p1', 'p2'],
          unchecked: [{ ruleId: 'at/page-language-mismatch', page: 'p2' }],
        }),
      ]),
    ).toEqual({ 'lang-hashed': 'fixed', 'lang-unhashed': 'open', contrast: 'fixed' });
  });

  it('still fixes through retestFixed, and fixes or reopens as before once the page can be judged', () => {
    const T3 = '2026-11-06T10:00:00.000Z';
    const T4 = '2026-11-09T10:00:00.000Z';
    const before = run({ timestamp: T1, pages: ['p1'], findings: [lang('lang', 'p1')] });
    const unjudged = run({
      timestamp: T2,
      pages: ['p1'],
      unchecked: [{ ruleId: 'at/page-language-mismatch', page: 'p1' }],
    });
    expect(
      statusById([
        before,
        { ...unjudged, source: 'retest', scope: 'partial', retestFixed: ['lang'] },
      ]),
    ).toEqual({ lang: 'fixed' });
    // Not fixed, so finding it again is not a reopen.
    const back = computeLifecycle([
      before,
      unjudged,
      run({ timestamp: T3, pages: ['p1'], findings: [lang('lang', 'p1')] }),
    ]);
    expect(back.findings[0]).toMatchObject({ status: 'open', reopened: 0 });
    expect(back.summary.fixedInWindow).toBe(0);
    const judged = computeLifecycle([before, unjudged, run({ timestamp: T4, pages: ['p1'] })]);
    expect(judged.findings[0]).toMatchObject({ status: 'fixed', fixedAt: T4 });
  });

  it('runs stored without the list behave as before', () => {
    const before = run({ timestamp: T1, pages: ['p1'], findings: [lang('lang', 'p1')] });
    const after = run({ timestamp: T2, pages: ['p1'] });
    expect(after).not.toHaveProperty('unchecked');
    expect(statusById([before, after])).toEqual({ lang: 'fixed' });
    expect(statusById([before, { ...after, unchecked: [] }])).toEqual({ lang: 'fixed' });
  });
});

describe('computeLifecycle fix round 1', () => {
  const T3 = '2026-11-06T10:00:00.000Z';
  const T4 = '2026-11-09T10:00:00.000Z';

  it('measures time to fix from the latest reopening', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: T2 }),
      run({ timestamp: T3, findings: [f('a')] }),
      run({ timestamp: T4 }),
    ]);
    expect(r.findings[0]).toMatchObject({
      status: 'fixed',
      reopened: 1,
      timeToFixMs: Date.parse(T4) - Date.parse(T3),
    });
    expect(r.findings[0]).not.toHaveProperty('openedAt');
  });

  it('throws RangeError for unparseable since or until', () => {
    expect(() => computeLifecycle([], { since: 'nope' })).toThrow(RangeError);
    expect(() => computeLifecycle([], { since: 'nope' })).toThrow('invalid since: nope');
    expect(() => computeLifecycle([], { until: 'nope' })).toThrow(RangeError);
    expect(() => computeLifecycle([], { until: 'nope' })).toThrow('invalid until: nope');
  });

  it('treats empty-string bounds as absent and does not echo them', () => {
    const r = computeLifecycle([run({ timestamp: T1, findings: [f('a')] })], {
      since: '',
      until: '',
    });
    expect(r.window).toEqual({});
    expect(r.summary.newInWindow).toBe(1);
  });

  it('ignores runs with an unparseable timestamp', () => {
    const r = computeLifecycle([
      run({ timestamp: T1, findings: [f('a')] }),
      run({ timestamp: 'garbage', runId: 'bad' }),
    ]);
    expect(r.findings[0]?.status).toBe('open');
    expect(r.summary.open.total).toBe(1);
  });

  it('starts the trend at the first run week when since is earlier', () => {
    const r = computeLifecycle([run({ timestamp: T1, findings: [f('a')] })], {
      since: '2020-01-01T00:00:00.000Z',
    });
    expect(r.trend[0]?.weekStart).toBe(new Date(weekStartUtc(Date.parse(T1))).toISOString());
  });
});

describe('median and weekStartUtc', () => {
  it('computes the median', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('returns the previous Monday for a Sunday night', () => {
    expect(new Date(weekStartUtc(Date.parse('2026-12-06T23:59:00.000Z'))).toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
    expect(new Date(weekStartUtc(Date.parse('2026-12-07T00:00:00.000Z'))).toISOString()).toBe(
      '2026-12-07T00:00:00.000Z',
    );
  });
});
