import type { AppFinding } from '../types.js';
import { formatRoute, parseRoute, regroupRoute, type Route } from './route.js';

describe('parseRoute', () => {
  it.each([
    ['', { view: 'summary' }],
    ['#', { view: 'summary' }],
    ['#main', { view: 'summary' }],
    ['#summary', { view: 'summary' }],
    ['#pages', { view: 'pages' }],
    ['#review-queue', { view: 'review' }],
    ['#since-last', { view: 'since-last' }],
    ['#flows', { view: 'flows' }],
    ['#flow-2-step-3-h', { view: 'anchor', anchor: 'flow-2-step-3-h' }],
    ['#focus-paths', { view: 'focus-paths' }],
    ['#reading-order', { view: 'reading-order' }],
    ['#wcag', { view: 'findings', group: 'wcag' }],
    ['#findings', { view: 'findings' }],
    ['#findings/page', { view: 'findings', group: 'page' }],
    [
      '#findings/problem/static%2Fimage-alt/4',
      { view: 'findings', group: 'problem', key: 'static/image-alt', n: 4 },
    ],
    [
      '#findings/problem/static%2Fimage-alt/x',
      { view: 'findings', group: 'problem', key: 'static/image-alt' },
    ],
    ['#findings/bogus/x', { view: 'findings' }],
    ['#findings/problem/%E0%A4%A', { view: 'findings', group: 'problem' }],
    ['#finding-12', { view: 'findings', n: 12 }],
    ['#question-3', { view: 'review', anchor: 'question-3' }],
    ['#tier-likely', { view: 'findings', tier: 'likely' }],
    ['#tier-bogus', { view: 'anchor', anchor: 'tier-bogus' }],
    ['#summary-h', { view: 'anchor', anchor: 'summary-h' }],
    ['#constructor', { view: 'anchor', anchor: 'constructor' }],
  ] as const)('%s', (hash, route) => {
    expect(parseRoute(hash)).toEqual(route);
  });
});

describe('formatRoute', () => {
  it('round-trips through parseRoute', () => {
    const routes: Route[] = [
      { view: 'summary' },
      { view: 'pages' },
      { view: 'review' },
      { view: 'focus-paths' },
      { view: 'reading-order' },
      { view: 'since-last' },
      { view: 'flows' },
      { view: 'findings' },
      { view: 'findings', group: 'wcag' },
      { view: 'findings', group: 'page', key: 'https://x.test/a?b=1#c d%' },
      { view: 'findings', group: 'problem', key: 'static/image-alt', n: 7 },
      { view: 'findings', group: 'problem', key: 'ünïcode/規則' },
    ];
    for (const route of routes) expect(parseRoute(formatRoute(route))).toEqual(route);
  });

  it('writes readable hashes', () => {
    expect(formatRoute({ view: 'review' })).toBe('#review-queue');
    expect(formatRoute({ view: 'findings', group: 'problem', key: 'static/image-alt', n: 2 })).toBe(
      '#findings/problem/static%2Fimage-alt/2',
    );
  });
});

describe('regroupRoute', () => {
  const f = (n: number, over: Partial<AppFinding> = {}): AppFinding => ({
    n,
    tier: 'likely',
    ruleId: 'at/reading-order',
    title: 'Reading order',
    url: 'https://x.test/a',
    pageLabel: 'x.test/a',
    state: 'default',
    viewport: 'desktop',
    selector: `#e${n}`,
    wcag: ['1.3.2'],
    focusPath: false,
    readingOrder: true,
    question: false,
    ...over,
  });
  const findings = [
    f(1, { tier: 'violation', ruleId: 'static/image-alt', wcag: ['1.1.1'] }),
    f(2, { url: 'https://x.test/b' }),
    f(3),
  ];

  it('keeps the open finding open, in its group under the new grouping', () => {
    const route: Route = { view: 'findings', group: 'problem', key: 'at/reading-order', n: 3 };
    expect(regroupRoute(route, findings, 'problem', 'page', 'all')).toEqual({
      view: 'findings',
      group: 'page',
      key: 'https://x.test/a',
      n: 3,
    });
  });

  it('keeps the first finding of an open group, in the current tier', () => {
    const route: Route = { view: 'findings', group: 'problem', key: 'at/reading-order' };
    expect(regroupRoute(route, findings, 'problem', 'wcag', 'all')).toEqual({
      view: 'findings',
      group: 'wcag',
      key: '1.3.2',
      n: 2,
    });
    expect(
      regroupRoute(
        { view: 'findings', group: 'page', key: 'https://x.test/a' },
        findings,
        'page',
        'problem',
        'likely',
      ),
    ).toEqual({
      view: 'findings',
      group: 'problem',
      key: 'at/reading-order',
      n: 3,
    });
  });

  it("opens the new grouping's list when nothing is open", () => {
    expect(regroupRoute({ view: 'findings' }, findings, 'problem', 'page', 'all')).toEqual({
      view: 'findings',
      group: 'page',
    });
    expect(regroupRoute({ view: 'summary' }, findings, 'problem', 'page', 'all')).toEqual({
      view: 'findings',
      group: 'page',
    });
    expect(
      regroupRoute(
        { view: 'findings', group: 'problem', key: 'gone' },
        findings,
        'problem',
        'page',
        'all',
      ),
    ).toEqual({ view: 'findings', group: 'page' });
  });
});
