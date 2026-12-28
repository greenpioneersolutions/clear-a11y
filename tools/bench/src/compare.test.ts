import {
  code,
  compareExternal,
  comparisonToMarkdown,
  diffFindings,
  readExternalSnapshot,
  type CompareFinding,
} from './compare.js';

interface SourceInput {
  matched?: string[];
  noise?: CompareFinding[];
  unmatched?: CompareFinding[];
  falsePositives?: CompareFinding[];
}

/** A minimal external `latest.json` in the shape `runExternalBenchmark` writes. */
function result(
  sources: SourceInput[],
  overall: {
    matched: number;
    expected: number;
    recall: number;
    violation?: { total: number; falsePositive: number };
    gaps?: {
      pageViewsPartial: number;
      entries: Array<{ engine: string; reason: string; ruleId?: string; pageViews: number }>;
    };
  },
) {
  return {
    suite: 'external',
    sources: sources.map((s, i) => ({
      source: { id: `s${i}` },
      result: {
        matched: (s.matched ?? []).map((id) => ({ id, page: 'p.html', rules: [] })),
        correctPatternNoise: s.noise ?? [],
        unmatchedFindings: s.unmatched ?? [],
        falsePositives: s.falsePositives ?? [],
      },
    })),
    overall: {
      matchedIssues: overall.matched,
      expectedIssues: overall.expected,
      recall: overall.recall,
      violation: { ...(overall.violation ?? { total: 0, falsePositive: 0 }), truePositive: 0 },
      ...(overall.gaps ? { gaps: { scans: 1, pageViews: 1, ...overall.gaps } } : {}),
    },
  };
}

const f = (page: string, ruleId: string, selector: string | null, tier = 'likely') => ({
  page,
  ruleId,
  selector,
  tier,
});

describe('readExternalSnapshot', () => {
  it('rejects a file that is not an external result', () => {
    expect(() => readExternalSnapshot({ overall: {} }, 'main')).toThrow(/main is not an external/);
    expect(() => readExternalSnapshot({ sources: [] }, 'main')).toThrow(/main/);
    expect(() => readExternalSnapshot(null, 'main')).toThrow(/main/);
  });

  it('joins the matched ids and findings of every source', () => {
    const s = readExternalSnapshot(
      result(
        [
          { matched: ['b/2', 'a/1'], noise: [f('a.html', 'r1', '#x')] },
          { matched: ['c/3'], unmatched: [f('c.html', 'r2', null)] },
        ],
        { matched: 3, expected: 4, recall: 0.75, violation: { total: 5, falsePositive: 1 } },
      ),
      'head',
    );
    expect(s.matchedIds).toEqual(['a/1', 'b/2', 'c/3']);
    expect(s.noise).toEqual([f('a.html', 'r1', '#x')]);
    expect(s.unmatched).toEqual([f('c.html', 'r2', null)]);
    expect(s).toMatchObject({
      matchedIssues: 3,
      expectedIssues: 4,
      recall: 0.75,
      violation: { total: 5, falsePositive: 1 },
      gaps: null,
    });
  });

  it('reads lists an older file lacks as empty', () => {
    const s = readExternalSnapshot(
      { sources: [{ result: { matched: [{ id: 'x' }] } }], overall: { recall: null } },
      'old',
    );
    expect(s).toMatchObject({
      matchedIds: ['x'],
      noise: [],
      unmatched: [],
      falsePositives: [],
      recall: null,
      gaps: null,
    });
  });

  it('reads the overall gap rows, with null for an engine-wide gap', () => {
    const s = readExternalSnapshot(
      result([], {
        matched: 0,
        expected: 0,
        recall: 0,
        gaps: {
          pageViewsPartial: 2,
          entries: [
            { engine: 'engine-visual', reason: 'cap', ruleId: 'visual/x', pageViews: 1 },
            { engine: 'engine-states', reason: 'time-budget', pageViews: 1 },
          ],
        },
      }),
      'b',
    );
    expect(s.gaps).toEqual({
      pageViewsPartial: 2,
      entries: [
        { engine: 'engine-visual', reason: 'cap', ruleId: 'visual/x', pageViews: 1 },
        { engine: 'engine-states', reason: 'time-budget', ruleId: null, pageViews: 1 },
      ],
    });
  });
});

describe('diffFindings', () => {
  it('keys on page, rule and selector, not tier', () => {
    const d = diffFindings(
      [f('a.html', 'r', '#x', 'likely'), f('a.html', 'r', '#y')],
      [f('a.html', 'r', '#x', 'needs-review'), f('a.html', 'r', '#z')],
    );
    expect(d.removed).toEqual([{ finding: f('a.html', 'r', '#y'), count: 1 }]);
    expect(d.added).toEqual([{ finding: f('a.html', 'r', '#z'), count: 1 }]);
  });

  it('counts a key that appears more often', () => {
    const d = diffFindings(
      [f('a.html', 'r', '#x')],
      [f('a.html', 'r', '#x'), f('a.html', 'r', '#x')],
    );
    expect(d.removed).toEqual([]);
    expect(d.added).toEqual([{ finding: f('a.html', 'r', '#x'), count: 1 }]);
  });

  it('tells a missing selector apart from an empty one', () => {
    const d = diffFindings([f('a.html', 'r', null)], [f('a.html', 'r', '')]);
    expect(d.removed).toHaveLength(1);
    expect(d.added).toHaveLength(1);
  });
});

describe('compareExternal', () => {
  const base = readExternalSnapshot(
    result(
      [
        {
          matched: ['gds/a', 'gds/b'],
          noise: [f('ok.html', 'at/x', '#n')],
          falsePositives: [f('p.html', 'static/y', '#fp', 'violation')],
        },
        { matched: ['act/c'], unmatched: [f('u.html', 'at/z', '#u')] },
      ],
      {
        matched: 3,
        expected: 4,
        recall: 0.75,
        violation: { total: 10, falsePositive: 1 },
        gaps: {
          pageViewsPartial: 5,
          entries: [
            { engine: 'engine-visual', reason: 'cap', ruleId: 'visual/h', pageViews: 4 },
            { engine: 'engine-keyboard', reason: 'cap', ruleId: 'keyboard/f', pageViews: 1 },
          ],
        },
      },
    ),
    'base',
  );
  const head = readExternalSnapshot(
    result(
      [
        { matched: ['gds/a', 'gds/d'], noise: [f('ok2.html', 'at/x', '#n')] },
        { matched: ['act/c'], unmatched: [f('u.html', 'at/z', '#u'), f('u.html', 'at/w', '#v')] },
      ],
      {
        matched: 3,
        expected: 4,
        recall: 0.75,
        violation: { total: 9, falsePositive: 0 },
        gaps: {
          pageViewsPartial: 1,
          entries: [{ engine: 'engine-states', reason: 'time-budget', pageViews: 1 }],
        },
      },
    ),
    'head',
  );
  const c = compareExternal(base, head);

  it('lists matched ids lost and gained', () => {
    expect(c.matched).toEqual({ lost: ['gds/b'], gained: ['gds/d'] });
  });

  it('lists noise, unmatched findings and false positives removed and new', () => {
    expect(c.noise.removed.map((x) => x.finding.page)).toEqual(['ok.html']);
    expect(c.noise.added.map((x) => x.finding.page)).toEqual(['ok2.html']);
    expect(c.unmatched.removed).toEqual([]);
    expect(c.unmatched.added.map((x) => x.finding.ruleId)).toEqual(['at/w']);
    expect(c.falsePositives.removed.map((x) => x.finding.selector)).toEqual(['#fp']);
    expect(c.falsePositives.added).toEqual([]);
  });

  it('keeps the headline numbers of each side', () => {
    expect(c.base).toEqual({
      matchedIssues: 3,
      expectedIssues: 4,
      recall: 0.75,
      violationTotal: 10,
      falsePositive: 1,
      pageViewsPartial: 5,
    });
    expect(c.head).toMatchObject({ violationTotal: 9, falsePositive: 0, pageViewsPartial: 1 });
  });

  it('lines up the gap rows of both sides, most page views first', () => {
    expect(c.gaps).toEqual([
      { engine: 'engine-visual', reason: 'cap', ruleId: 'visual/h', base: 4, head: 0 },
      { engine: 'engine-keyboard', reason: 'cap', ruleId: 'keyboard/f', base: 1, head: 0 },
      { engine: 'engine-states', reason: 'time-budget', ruleId: null, base: 0, head: 1 },
    ]);
  });

  it('writes markdown that flags lost matches and lists every section', () => {
    const md = comparisonToMarkdown(c, { baseLabel: 'main@9281718', headLabel: 'feat/x' });
    expect(md).toContain('## External benchmark compared with `main@9281718`');
    expect(md).toContain('Check before merging: `feat/x` lost 1 matched issue(s)');
    expect(md).toContain('| Matched / expected | 3 / 4 | 3 / 4 | 0 |');
    expect(md).toContain('| Recall | 75.0% | 75.0% | 0 |');
    expect(md).toContain('| False positives | 1 | 0 | -1 |');
    expect(md).toContain('| Partial page views | 5 | 1 | -4 |');
    expect(md).toContain('### Matched issues lost (1)\n\n- `gds/b`');
    expect(md).toContain('### Matched issues gained (1)\n\n- `gds/d`');
    expect(md).toContain('### New correct-pattern noise (1)\n\n- `ok2.html` `at/x` `#n` (likely)');
    expect(md).toContain('### New false positives (0)\n\nNone.');
    expect(md).toContain('| `engine-states` | `time-budget` | (whole engine) | 0 | 1 |');
  });

  it('says so when nothing was lost', () => {
    const md = comparisonToMarkdown(compareExternal(base, base), {
      baseLabel: 'main',
      headLabel: 'b',
    });
    expect(md).toContain(
      '`b` lost no matched issue and has no new false positive or correct-pattern noise',
    );
    expect(md).not.toContain('Check before merging');
  });

  it('caps long lists', () => {
    const many = readExternalSnapshot(
      result([{ matched: Array.from({ length: 7 }, (_, i) => `id/${i}`) }], {
        matched: 7,
        expected: 7,
        recall: 1,
      }),
      'many',
    );
    const md = comparisonToMarkdown(compareExternal(many, head), {
      baseLabel: 'main',
      headLabel: 'b',
      limit: 3,
    });
    expect(md).toContain('### Matched issues lost (7)');
    expect(md).toContain('- +4 more');
  });
});

describe('code', () => {
  it('keeps text from ending the span or splitting a table cell', () => {
    expect(code('a`b|c\nd')).toBe("`a'b\\|c d`");
  });

  it('shortens long text quickly', () => {
    const long = `${'`|\n'.repeat(50_000)}x`;
    const out = code(long);
    expect(out.length).toBeLessThan(500);
    expect(out.endsWith('...`')).toBe(true);
  });
});
