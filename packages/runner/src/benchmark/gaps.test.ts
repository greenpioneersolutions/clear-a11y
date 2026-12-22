import type { IncompletePage, ScanResult } from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import { createGapTally, mergeGaps, scoreBenchmark, benchmarkToMarkdown } from './index.js';
import { externalBenchmarkToMarkdown, scoreExternalBenchmark } from './index.js';

const entry = (
  state: string,
  engine: string,
  reason: IncompletePage['reason'] = 'cap',
  ruleId?: string,
): IncompletePage => ({
  url: 'http://x/a',
  state,
  viewport: 'desktop',
  engine,
  reason,
  ...(ruleId ? { ruleId } : {}),
});

const scan = (
  states: string[],
  incompletePages?: IncompletePage[],
  error?: string,
): Pick<ScanResult, 'pages' | 'incompletePages'> => ({
  pages: [{ url: 'http://x/a', viewport: 'desktop', states, ...(error ? { error } : {}) }],
  ...(incompletePages ? { incompletePages } : {}),
});

describe('createGapTally', () => {
  it('is all zeros when empty', () => {
    expect(createGapTally().summary()).toEqual({
      scans: 0,
      scansPartial: 0,
      pageViews: 0,
      pageViewsWithGap: 0,
      pageViewsPartial: 0,
      partialByReason: {},
      partialByEngine: {},
      pageViewsPartialRuleOnly: 0,
      pageViewsTooLittleText: 0,
      tooLittleTextByRule: {},
      entries: [],
    });
  });

  it('sums states and skips errored pages', () => {
    const t = createGapTally();
    t.add(scan(['default', 'menu']));
    t.add(scan(['default'], undefined, 'boom'));
    expect(t.summary()).toMatchObject({ scans: 2, pageViews: 2, pageViewsWithGap: 0 });
  });

  it('counts a page view with two entries once', () => {
    const t = createGapTally();
    t.add(
      scan(
        ['default'],
        [entry('default', 'engine-at'), entry('default', 'engine-keyboard', 'cap', 'keyboard/x')],
      ),
    );
    const s = t.summary();
    expect(s.pageViewsWithGap).toBe(1);
    expect(s.pageViewsPartial).toBe(1);
    expect(s.entries).toHaveLength(2);
  });

  it('does not make a run partial for ai and persona entries', () => {
    const t = createGapTally();
    t.add(
      scan(['default'], [entry('default', 'ai-judges'), entry('default', 'persona-keyboard-only')]),
    );
    expect(t.summary()).toMatchObject({
      scans: 1,
      scansPartial: 0,
      pageViewsWithGap: 1,
      pageViewsPartial: 0,
    });
  });

  it('makes the scan partial for a default engine entry', () => {
    const t = createGapTally();
    t.add(scan(['default'], [entry('default', 'engine-keyboard')]));
    expect(t.summary()).toMatchObject({ scansPartial: 1, pageViewsPartial: 1 });
  });

  it('groups and sorts entries, counting a page view per scan', () => {
    const t = createGapTally();
    t.add(
      scan(
        ['default', 'b'],
        [entry('default', 'engine-keyboard'), entry('b', 'engine-at', 'incomplete')],
      ),
    );
    t.add(
      scan(
        ['default'],
        [
          entry('default', 'engine-keyboard'),
          entry('default', 'engine-keyboard', 'cap', 'keyboard/a'),
        ],
      ),
    );
    expect(t.summary().entries).toEqual([
      {
        engine: 'engine-keyboard',
        reason: 'cap',
        pageViews: 2,
        views: [
          { page: 'http://x/a', state: 'default', viewport: 'desktop' },
          { page: 'http://x/a', state: 'default', viewport: 'desktop' },
        ],
      },
      {
        engine: 'engine-at',
        reason: 'incomplete',
        pageViews: 1,
        views: [{ page: 'http://x/a', state: 'b', viewport: 'desktop' }],
      },
      {
        engine: 'engine-keyboard',
        reason: 'cap',
        ruleId: 'keyboard/a',
        pageViews: 1,
        views: [{ page: 'http://x/a', state: 'default', viewport: 'desktop' }],
      },
    ]);
  });

  it('lists a page view once even when the same entry repeats in one scan', () => {
    const t = createGapTally();
    t.add(scan(['default'], [entry('default', 'engine-at'), entry('default', 'engine-at')]));
    const [row] = t.summary().entries;
    expect(row?.pageViews).toBe(1);
    expect(row?.views).toHaveLength(1);
  });

  it('applies pageOf, and names the URL without it', () => {
    const named = createGapTally({ pageOf: (u) => u.replace('http://x/', '') });
    named.add(scan(['default'], [entry('default', 'engine-at')]));
    expect(named.summary().entries[0]?.views).toEqual([
      { page: 'a', state: 'default', viewport: 'desktop' },
    ]);
    const raw = createGapTally();
    raw.add(scan(['default'], [entry('default', 'engine-at')]));
    expect(raw.summary().entries[0]?.views?.[0]?.page).toBe('http://x/a');
  });

  it('sorts views by page, then state', () => {
    const t = createGapTally();
    t.add(
      scan(
        ['menu', 'default'],
        [
          { ...entry('menu', 'engine-at'), url: 'http://x/a' },
          { ...entry('default', 'engine-at'), url: 'http://x/b' },
          { ...entry('default', 'engine-at'), url: 'http://x/a' },
        ],
      ),
    );
    expect(t.summary().entries[0]?.views?.map((v) => `${v.page}:${v.state}`)).toEqual([
      'http://x/a:default',
      'http://x/a:menu',
      'http://x/b:default',
    ]);
  });

  it('breaks partial page views down by reason, engine and rule scope', () => {
    const t = createGapTally();
    // A page view with a rule gap and an engine-wide gap of two reasons and engines.
    t.add(
      scan(
        ['default'],
        [
          entry('default', 'engine-at', 'incomplete', 'at/page-language-mismatch'),
          entry('default', 'engine-keyboard', 'cap'),
        ],
      ),
    );
    // Two rule gaps of one engine on one page view: counted once per reason and engine.
    t.add(
      scan(
        ['default'],
        [
          entry('default', 'engine-visual', 'cap', 'visual/a'),
          entry('default', 'engine-visual', 'cap', 'visual/b'),
        ],
      ),
    );
    // An opt-in engine's gap counts nowhere in the breakdown.
    t.add(scan(['default'], [entry('default', 'ai-judges', 'time-budget')]));
    expect(t.summary()).toMatchObject({
      pageViewsPartial: 2,
      partialByReason: { cap: 2, incomplete: 1 },
      partialByEngine: { 'engine-at': 1, 'engine-keyboard': 1, 'engine-visual': 1 },
      pageViewsPartialRuleOnly: 1,
    });
    expect(Object.keys(t.summary().partialByReason ?? {})).toEqual(['cap', 'incomplete']);
  });

  it('counts too-little-text apart: not a gap, not partial, not a row (ADR 0026 Amendment 1)', () => {
    const t = createGapTally();
    const lang = 'at/page-language-mismatch';
    // A short page: only too-little-text.
    t.add(scan(['default'], [entry('default', 'engine-at', 'too-little-text', lang)]));
    // A short page that also had a real gap: partial for the gap, and still counted as short.
    t.add(
      scan(
        ['default'],
        [
          entry('default', 'engine-at', 'too-little-text', lang),
          entry('default', 'engine-at', 'too-little-text', 'at/other'),
          entry('default', 'engine-keyboard', 'incomplete'),
        ],
      ),
    );
    const s = t.summary();
    expect(s).toMatchObject({
      scans: 2,
      scansPartial: 1,
      pageViews: 2,
      pageViewsWithGap: 1,
      pageViewsPartial: 1,
      partialByReason: { incomplete: 1 },
      partialByEngine: { 'engine-keyboard': 1 },
      pageViewsTooLittleText: 2,
      tooLittleTextByRule: { [lang]: 2, 'at/other': 1 },
    });
    expect(s.entries.map((e) => e.reason)).toEqual(['incomplete']);
    expect(Object.keys(s.tooLittleTextByRule ?? {})).toEqual([lang, 'at/other']);
  });

  it('counts an engine-wide too-little-text entry under its engine', () => {
    const t = createGapTally();
    t.add(scan(['default'], [entry('default', 'engine-at', 'too-little-text')]));
    expect(t.summary()).toMatchObject({
      pageViewsTooLittleText: 1,
      tooLittleTextByRule: { 'engine-at': 1 },
      pageViewsPartial: 0,
    });
  });

  it('adds page views but no gaps when incompletePages is absent', () => {
    const t = createGapTally();
    t.add(scan(['default']));
    expect(t.summary()).toMatchObject({ scans: 1, pageViews: 1, pageViewsWithGap: 0, entries: [] });
  });
});

describe('mergeGaps', () => {
  it('adds up the partial breakdown of every part, like one tally over all scans', () => {
    const scans = [
      scan(['default'], [entry('default', 'engine-at', 'incomplete', 'at/x')]),
      scan(['default'], [entry('default', 'engine-keyboard', 'cap')]),
      scan(['default'], [entry('default', 'engine-at', 'incomplete', 'at/x')]),
    ];
    const whole = createGapTally();
    for (const s of scans) whole.add(s);
    const a = createGapTally();
    const b = createGapTally();
    a.add(scans[0] as (typeof scans)[number]);
    b.add(scans[1] as (typeof scans)[number]);
    b.add(scans[2] as (typeof scans)[number]);
    const merged = mergeGaps([a.summary(), b.summary()]);
    expect(merged).toMatchObject({
      partialByReason: whole.summary().partialByReason,
      partialByEngine: whole.summary().partialByEngine,
      pageViewsPartialRuleOnly: 2,
    });
    expect(Object.keys(merged.partialByReason ?? {})).toEqual(['incomplete', 'cap']);
  });

  it('adds up too-little-text counts, like one tally over all scans', () => {
    const short = (ruleId: string) =>
      scan(['default'], [entry('default', 'engine-at', 'too-little-text', ruleId)]);
    const a = createGapTally();
    const b = createGapTally();
    a.add(short('at/x'));
    b.add(short('at/x'));
    b.add(short('at/y'));
    expect(mergeGaps([a.summary(), b.summary()])).toMatchObject({
      pageViewsTooLittleText: 3,
      tooLittleTextByRule: { 'at/x': 2, 'at/y': 1 },
      pageViewsWithGap: 0,
      pageViewsPartial: 0,
    });
  });

  it('leaves the breakdown out when every part predates it', () => {
    const old = {
      scans: 1,
      scansPartial: 1,
      pageViews: 1,
      pageViewsWithGap: 1,
      pageViewsPartial: 1,
      entries: [],
    };
    const merged = mergeGaps([old, old]);
    expect(merged).not.toHaveProperty('partialByReason');
    expect(merged).not.toHaveProperty('pageViewsPartialRuleOnly');
    expect(merged).not.toHaveProperty('pageViewsTooLittleText');
    expect(merged).not.toHaveProperty('tooLittleTextByRule');
    expect(merged.pageViewsPartial).toBe(2);
  });
});

describe('gaps in the markdown reports', () => {
  const t = createGapTally();
  t.add(scan(['default', 'b'], [entry('default', 'engine-keyboard', 'cap', 'keyboard/a')]));
  const gaps = t.summary();
  const base = scoreBenchmark([], new Map());

  it('benchmarkToMarkdown shows the section only with gaps', () => {
    const md = benchmarkToMarkdown({ ...base, gaps });
    expect(md).toContain('## Gaps (ADR 0026)');
    expect(md).toContain(
      '1 of 2 page views (50.0%) had a gap; 1 page views in 1 of 1 scans would make a run partial.',
    );
    expect(md).toContain('| engine-keyboard | cap | keyboard/a | 1 |');
    expect(md).toContain(
      'Page views that would make a run partial, by reason: cap 1; by engine: engine-keyboard 1.',
    );
    expect(md).toContain(
      "1 of the 1 left only named rules unchecked (every other check finished); 0 left a whole engine's checks unchecked.",
    );
    expect(benchmarkToMarkdown(base)).not.toContain('Gaps (ADR 0026)');
  });

  it('omits the breakdown for results recorded before it, and when nothing is partial', () => {
    const { partialByReason, partialByEngine, pageViewsPartialRuleOnly, ...old } = gaps;
    expect([partialByReason, partialByEngine, pageViewsPartialRuleOnly]).toHaveLength(3);
    expect(benchmarkToMarkdown({ ...base, gaps: old })).not.toContain('by reason');
    const none = createGapTally();
    none.add(scan(['default'], [entry('default', 'ai-judges')]));
    expect(benchmarkToMarkdown({ ...base, gaps: none.summary() })).not.toContain('by reason');
  });

  it('lists too little text on its own line, outside the gap headline (Amendment 1)', () => {
    const short = createGapTally();
    short.add(
      scan(
        ['default'],
        [entry('default', 'engine-at', 'too-little-text', 'at/page-language-mismatch')],
      ),
    );
    const md = benchmarkToMarkdown({ ...base, gaps: short.summary() });
    expect(md).toContain(
      '0 of 1 page views (0.0%) had a gap; 0 page views in 0 of 1 scans would make a run partial.',
    );
    expect(md).toContain(
      "Too little text: 1 page views had too little text for a rule to judge (by rule: at/page-language-mismatch 1). Not counted as gaps: they don't make a run partial.",
    );
    expect(md).not.toContain('| engine-at |');
    expect(benchmarkToMarkdown({ ...base, gaps })).not.toContain('Too little text');
  });

  it('externalBenchmarkToMarkdown shows the section only with gaps', () => {
    const r = scoreExternalBenchmark([], new Map());
    const md = externalBenchmarkToMarkdown({ ...r, overall: { ...r.overall, gaps } });
    expect(md).toContain('## Gaps (ADR 0026)');
    expect(externalBenchmarkToMarkdown(r)).not.toContain('Gaps (ADR 0026)');
  });
});

describe('the Examples column', () => {
  const base = scoreBenchmark([], new Map());
  const row = (views: { page: string; state?: string; viewport?: string }[]) => {
    const gaps = {
      scans: 1,
      scansPartial: 1,
      pageViews: views.length,
      pageViewsWithGap: views.length,
      pageViewsPartial: views.length,
      entries: [
        {
          engine: 'engine-at',
          reason: 'cap' as const,
          pageViews: views.length,
          views: views.map((v) => ({ state: 'default', viewport: 'desktop', ...v })),
        },
      ],
    };
    return benchmarkToMarkdown({ ...base, gaps })
      .split('\n')
      .find((l) => l.startsWith('| engine-at'));
  };

  it('prints one view', () => {
    expect(row([{ page: 'a' }])).toBe('| engine-at | cap | (engine-wide) | 1 | `a` |');
  });

  it('adds a non-default state', () => {
    expect(row([{ page: 'a', state: 'menu' }])).toContain('| `a` (menu) |');
  });

  it('prints 3 names and the rest as "+N more"', () => {
    const r = row(['a', 'b', 'c', 'd', 'e'].map((page) => ({ page })));
    expect(r).toContain('| `a`, `b`, `c` +2 more |');
  });

  it('adds the viewport only when views use more than one', () => {
    expect(row([{ page: 'a' }, { page: 'b', viewport: 'mobile' }])).toContain(
      '`a` @desktop, `b` @mobile',
    );
  });

  it('escapes pipes in page names', () => {
    expect(row([{ page: 'a|b' }])).toContain('`a\\|b`');
  });

  it('encodes backticks in page names so the code span stays closed', () => {
    expect(row([{ page: 'a`b' }])).toContain('`a%60b`');
  });
});
