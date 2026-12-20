import type { AppFinding } from '../types.js';
import { filterByTier, groupFindings } from './group.js';

const f = (n: number, over: Partial<AppFinding> = {}): AppFinding => ({
  n,
  tier: 'likely',
  ruleId: 'r/a',
  title: 'Rule A',
  url: 'https://x.test/a',
  pageLabel: 'x.test/a',
  state: 'default',
  viewport: 'desktop',
  selector: `#e${n}`,
  wcag: ['1.4.3'],
  focusPath: false,
  readingOrder: false,
  question: false,
  ...over,
});

const list: AppFinding[] = [
  f(1, { tier: 'violation', ruleId: 'r/b', title: 'Rule B', wcag: ['1.1.1'] }),
  f(2),
  f(3, { url: 'https://x.test/b', pageLabel: 'x.test/b' }),
  f(4, { tier: 'needs-review', ruleId: 'r/c', title: 'Rule C', wcag: [] }),
  f(5, { ruleId: 'r/d', title: 'Rule D' }),
];
const sc = { '1.1.1': '1.1.1 Non-text Content', '1.4.3': '1.4.3 Contrast (Minimum)' };

describe('groupFindings', () => {
  it('groups by problem, worst tier first, then by size', () => {
    expect(groupFindings(list, 'problem')).toEqual([
      { key: 'r/b', label: 'Rule B', tier: 'violation', items: [1], pages: 1 },
      { key: 'r/a', label: 'Rule A', tier: 'likely', items: [2, 3], pages: 2 },
      { key: 'r/d', label: 'Rule D', tier: 'likely', items: [5], pages: 1 },
      { key: 'r/c', label: 'Rule C', tier: 'needs-review', items: [4], pages: 1 },
    ]);
  });

  it('groups by page with the worst tier on the page', () => {
    expect(groupFindings(list, 'page')).toEqual([
      {
        key: 'https://x.test/a',
        label: 'x.test/a',
        tier: 'violation',
        items: [1, 2, 4, 5],
        pages: 1,
      },
      { key: 'https://x.test/b', label: 'x.test/b', tier: 'likely', items: [3], pages: 1 },
    ]);
  });

  it('groups by primary WCAG criterion, with a label for none', () => {
    expect(groupFindings(list, 'wcag', sc).map((g) => [g.key, g.label, g.items])).toEqual([
      ['1.1.1', '1.1.1 Non-text Content', [1]],
      ['1.4.3', '1.4.3 Contrast (Minimum)', [2, 3, 5]],
      ['none', 'Best practice (no WCAG criterion)', [4]],
    ]);
  });

  it('raises a group to its worst tier whatever the order', () => {
    const [group] = groupFindings([f(1), f(2, { tier: 'violation' })], 'problem');
    expect(group?.tier).toBe('violation');
  });

  it('breaks ties by label, then key, by code unit (not locale)', () => {
    const tied = [
      f(1, { ruleId: 'r/y', title: 'beta' }),
      f(2, { ruleId: 'r/x', title: 'Beta' }),
      f(3, { ruleId: 'r/w', title: 'alpha' }),
    ];
    expect(groupFindings(tied, 'problem').map((g) => g.key)).toEqual(['r/x', 'r/w', 'r/y']);
  });
});

describe('filterByTier', () => {
  it('keeps everything for "all" and one tier otherwise', () => {
    expect(filterByTier(list, 'all')).toHaveLength(5);
    expect(filterByTier(list, 'likely').map((x) => x.n)).toEqual([2, 3, 5]);
  });
});
