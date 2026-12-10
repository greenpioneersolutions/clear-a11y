import type { IncompletePage, ScanResult } from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import { createGapTally, scoreBenchmark, benchmarkToMarkdown } from './index.js';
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

  it('adds page views but no gaps when incompletePages is absent', () => {
    const t = createGapTally();
    t.add(scan(['default']));
    expect(t.summary()).toMatchObject({ scans: 1, pageViews: 1, pageViewsWithGap: 0, entries: [] });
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
    expect(benchmarkToMarkdown(base)).not.toContain('Gaps (ADR 0026)');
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
