import {
  rankAxeRules,
  rankingMarkdown,
  replaceMarkedBlock,
  tallySource,
  type RankingFinding,
} from './axe-ranking.ts';

const f = (ruleId: string, page: string, tier = 'violation'): RankingFinding => ({
  ruleId,
  page,
  tier,
});

describe('axe rule ranking', () => {
  it('counts pages, findings and violations per axe rule and source, ignoring other layers', () => {
    const t = tallySource('seeded', [
      f('static/color-contrast', 'a.html'),
      f('static/color-contrast', 'a.html'),
      f('static/color-contrast', 'b.html', 'needs-review'),
      f('keyboard/keyboard-trap', 'a.html'),
    ]);
    tallySource('ext', [f('static/color-contrast', 'x.html')], t);
    expect([...t.keys()]).toEqual(['color-contrast']);
    expect(t.get('color-contrast')).toEqual({
      id: 'color-contrast',
      pagesBySource: { seeded: 2, ext: 1 },
      sources: 2,
      pages: 3,
      findings: 4,
      violations: 3,
    });
  });

  it('ranks by sources, then pages, then findings, then id', () => {
    const t = tallySource('a', [
      f('static/many-pages', '1'),
      f('static/many-pages', '2'),
      f('static/many-pages', '3'),
      f('static/two-sources', '1'),
      f('static/b-tie', '1'),
      f('static/a-tie', '1'),
      f('static/more-findings', '1'),
      f('static/more-findings', '1'),
    ]);
    tallySource('b', [f('static/two-sources', '1')], t);
    expect(rankAxeRules(t.values()).map((r) => r.id)).toEqual([
      'two-sources',
      'many-pages',
      'more-findings',
      'a-tie',
      'b-tie',
    ]);
  });

  it('renders a table with a column per source and marks the first round', () => {
    const t = tallySource('seeded', [f('static/color-contrast', 'a'), f('static/label', 'a')]);
    const md = rankingMarkdown({
      ranked: rankAxeRules(t.values()),
      sources: [
        { id: 'seeded', label: 'Seeded', pages: 10 },
        { id: 'ext', label: 'GDS', pages: 5 },
      ],
      wcag: new Map([
        ['color-contrast', ['1.4.3']],
        ['label', ['4.1.2', '1.3.1']],
      ]),
      top: 1,
    });
    expect(md.split('\n')).toEqual([
      '| # | axe rule | WCAG | Sources | Pages | Findings | Seeded (10) | GDS (5) | First 1 |',
      '|---|---|---|---|---|---|---|---|---|',
      '| 1 | `color-contrast` | 1.4.3 | 1 | 1 | 1 | 1 | 0 | yes |',
      '| 2 | `label` | 4.1.2, 1.3.1 | 1 | 1 | 1 | 1 | 0 |  |',
    ]);
  });

  it('replaces the marked block and refuses to run without markers', () => {
    const doc = 'a\n<!-- r:start -->\nold\n<!-- r:end -->\nb';
    expect(replaceMarkedBlock(doc, 'r', 'new\n')).toBe(
      'a\n<!-- r:start -->\nnew\n<!-- r:end -->\nb',
    );
    expect(() => replaceMarkedBlock('a', 'r', 'x')).toThrow(/not found/);
  });
});
