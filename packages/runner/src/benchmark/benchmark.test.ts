import { createFinding, type ExpectedPage, type Finding } from '@clear-a11y/core';
import {
  benchmarkToMarkdown,
  namesInstance,
  pagePathOf,
  questionsPerPage,
  runBenchmark,
  scoreBenchmark,
  selectorsMatch,
} from './index.js';

const BASE = 'http://127.0.0.1:4000/';

const finding = (
  page: string,
  selector: string,
  wcag: string[],
  tier: Finding['tier'] = 'violation',
  engine = 'engine-static',
) =>
  createFinding({
    ruleId: `${engine.replace('engine-', '')}/rule`,
    wcag,
    tier,
    confidence: 0.9,
    engine,
    page: { url: BASE + page },
    target: { selector },
    message: 'msg',
    ...(tier === 'needs-review' ? { question: 'q?' } : {}),
  });

const expected: ExpectedPage[] = [
  {
    page: 'static/img.html',
    title: 'img',
    correctPattern: false,
    issues: [
      { id: 'img#1', wcag: ['1.1.1'], selector: '#hero', layer: 'static', description: 'no alt' },
    ],
  },
  {
    page: 'keyboard/order.html',
    title: 'order',
    correctPattern: false,
    issues: [
      {
        id: 'order#1',
        wcag: ['2.4.3'],
        selector: '#last-name | #country',
        layer: 'keyboard',
        description: 'backward',
      },
      {
        id: 'order#2',
        wcag: ['2.4.7', '2.4.11'],
        selector: '#submit',
        layer: 'keyboard',
        description: 'no focus ring',
      },
    ],
  },
  { page: 'static/ok.html', title: 'ok', correctPattern: true, issues: [] },
];

describe('selectorsMatch', () => {
  it('matches exact, nested and alternative selectors', () => {
    expect(selectorsMatch('#hero', '#hero')).toBe(true);
    expect(selectorsMatch('main > img#hero', '#hero')).toBe(true);
    expect(selectorsMatch('#country', '#last-name | #country')).toBe(true);
    expect(selectorsMatch('anything', '*')).toBe(true);
    expect(selectorsMatch('html', 'html')).toBe(true);
  });

  it('does not match prefixes of other ids or tag names inside words', () => {
    expect(selectorsMatch('#hero-title', '#hero')).toBe(false);
    expect(selectorsMatch('main', 'a')).toBe(false);
    expect(selectorsMatch('nav > a', 'a')).toBe(true);
  });
});

describe('pagePathOf', () => {
  it('maps URLs to fixture paths', () => {
    expect(pagePathOf(`${BASE}static/img.html`, BASE)).toBe('static/img.html');
    expect(pagePathOf(`${BASE}static/img.html?x=1#y`, 'http://127.0.0.1:4000')).toBe(
      'static/img.html',
    );
  });
});

describe('scoreBenchmark', () => {
  it('computes recall, violation precision, per-SC and per-layer numbers', () => {
    const findings = new Map<string, Finding[]>([
      [
        'static/img.html',
        [
          finding('static/img.html', 'img#hero', ['1.1.1']),
          finding('static/img.html', '#other', ['1.4.3']),
        ],
      ],
      [
        'keyboard/order.html',
        [finding('keyboard/order.html', '#country', ['2.4.3'], 'likely', 'engine-keyboard')],
      ],
      ['static/ok.html', [finding('static/ok.html', 'p', ['1.4.3'], 'needs-review')]],
    ]);
    const r = scoreBenchmark(expected, findings, { now: new Date(0) });
    expect(r.expectedIssues).toBe(3);
    expect(r.matchedIssues).toBe(2);
    expect(r.recall).toBe(0.667);
    expect(r.violation).toEqual({ total: 2, truePositive: 1, falsePositive: 1, precision: 0.5 });
    expect(r.bySc['2.4.7']).toEqual({ expected: 1, matched: 0, recall: 0 });
    expect(r.byLayer['keyboard']).toEqual({ expected: 2, matched: 1, recall: 0.5 });
    expect(r.foundBy).toEqual({ keyboard: 1, static: 1 });
    expect(r.missed.map((m) => m.id)).toEqual(['order#2']);
    expect(r.correctPatternNoise).toHaveLength(1);
    expect(r.findings.byTier).toEqual({ violation: 2, likely: 1, 'needs-review': 1 });
  });

  it('counts a multi-criterion issue once in totals and under each criterion it is cited for', () => {
    const tooltip: ExpectedPage[] = [
      {
        page: 'states/tooltip.html',
        title: 'tooltip',
        correctPattern: false,
        issues: [
          {
            id: 'tooltip#1',
            wcag: ['2.1.1', '1.4.13'],
            selector: '#tip',
            layer: 'states',
            description: 'tooltip on hover only',
          },
        ],
      },
    ];
    const r = scoreBenchmark(
      tooltip,
      new Map([
        [
          'states/tooltip.html',
          [finding('states/tooltip.html', '#tip', ['1.4.13'], 'likely', 'engine-states')],
        ],
      ]),
    );
    expect(r.expectedIssues).toBe(1);
    expect(r.matchedIssues).toBe(1);
    expect(r.byLayer['states']).toEqual({ expected: 1, matched: 1, recall: 1 });
    expect(r.bySc).toEqual({
      '1.4.13': { expected: 1, matched: 1, recall: 1 },
      '2.1.1': { expected: 1, matched: 0, recall: 0 },
    });
    expect(r.matched).toEqual([
      {
        page: 'states/tooltip.html',
        id: 'tooltip#1',
        wcag: ['2.1.1', '1.4.13'],
        layer: 'states',
        description: 'tooltip on hover only',
        rules: ['states/rule'],
        uncited: ['2.1.1'],
      },
    ]);
    expect(r.missed).toEqual([]);
  });

  it('lists matched issues with the rules that matched them', () => {
    const r = scoreBenchmark(
      expected,
      new Map([['static/img.html', [finding('static/img.html', 'img#hero', ['1.1.1'])]]]),
    );
    expect(r.matched).toEqual([
      {
        page: 'static/img.html',
        id: 'img#1',
        wcag: ['1.1.1'],
        layer: 'static',
        description: 'no alt',
        rules: ['static/rule'],
      },
    ]);
    // A missed issue counts as expected under each criterion it lists.
    expect(r.bySc['2.4.11']).toEqual({ expected: 1, matched: 0, recall: 0 });
  });

  it('lists likely and needs-review findings on barrier pages that match no expected issue', () => {
    const r = scoreBenchmark(
      expected,
      new Map([
        [
          'keyboard/order.html',
          [
            // Matches order#1: not listed.
            finding('keyboard/order.html', '#country', ['2.4.3'], 'likely', 'engine-keyboard'),
            finding('keyboard/order.html', '#dialog', ['2.1.2'], 'likely', 'engine-keyboard'),
            finding('keyboard/order.html', '#help', ['3.3.2'], 'needs-review', 'engine-at'),
            // An unmatched violation is a false positive, not listed here.
            finding('keyboard/order.html', '#banner', ['1.4.3']),
          ],
        ],
        // Correct-pattern pages report everything as noise instead.
        ['static/ok.html', [finding('static/ok.html', 'p', ['1.4.3'], 'likely')]],
      ]),
    );
    expect(r.unmatchedFindings).toEqual([
      {
        page: 'keyboard/order.html',
        ruleId: 'keyboard/rule',
        selector: '#dialog',
        tier: 'likely',
        wcag: ['2.1.2'],
        state: 'default',
        message: 'msg',
      },
      {
        page: 'keyboard/order.html',
        ruleId: 'at/rule',
        selector: '#help',
        tier: 'needs-review',
        wcag: ['3.3.2'],
        state: 'default',
        message: 'msg',
      },
    ]);
    expect(r.falsePositives.map((f) => f.selector)).toEqual(['#banner']);
    expect(r.correctPatternNoise.map((f) => f.selector)).toEqual(['p']);
    const md = benchmarkToMarkdown(r);
    expect(md).toContain('## Unmatched findings (likely and needs-review)');
    expect(md).toContain(
      '- `keyboard/order.html`\n  - keyboard/rule [likely] on `#dialog` (2.1.2)',
    );
    expect(md).toContain('  - at/rule [needs-review] on `#help` (3.3.2)');
  });

  it('reports precision of every tier, by criterion, and questions per page', () => {
    const r = scoreBenchmark(
      expected,
      new Map([
        [
          'static/img.html',
          [
            finding('static/img.html', 'img#hero', ['1.1.1']),
            finding('static/img.html', '#other', ['1.4.3'], 'likely'),
            finding('static/img.html', '#hero', ['1.1.1'], 'needs-review'),
            finding('static/img.html', '#x', ['1.3.1'], 'needs-review'),
          ],
        ],
        [
          'keyboard/order.html',
          [
            finding('keyboard/order.html', '#country', ['2.4.3'], 'likely', 'engine-keyboard'),
            finding('keyboard/order.html', '#submit', ['2.4.7'], 'needs-review', 'engine-keyboard'),
          ],
        ],
        [
          'static/ok.html',
          [
            finding('static/ok.html', 'p', ['1.4.3'], 'needs-review'),
            finding('static/ok.html', 'p', ['1.4.3'], 'likely'),
          ],
        ],
      ]),
      { now: new Date(0) },
    );
    expect(r.precisionByTier).toEqual({
      violation: { total: 1, matched: 1, unmatched: 0, onCorrectPatternPages: 0, precision: 1 },
      likely: { total: 3, matched: 1, unmatched: 1, onCorrectPatternPages: 1, precision: 0.333 },
      'needs-review': {
        total: 4,
        matched: 2,
        unmatched: 1,
        onCorrectPatternPages: 1,
        precision: 0.5,
      },
    });
    // The violation row agrees with the headline violation precision.
    expect(r.precisionByTier?.violation.precision).toBe(r.violation.precision);
    expect(r.precisionBySc).toEqual({
      '1.1.1': {
        violation: { total: 1, matched: 1, precision: 1 },
        'needs-review': { total: 1, matched: 1, precision: 1 },
      },
      '1.3.1': { 'needs-review': { total: 1, matched: 0, precision: 0 } },
      '1.4.3': {
        likely: { total: 2, matched: 0, precision: 0 },
        'needs-review': { total: 1, matched: 0, precision: 0 },
      },
      '2.4.3': { likely: { total: 1, matched: 1, precision: 1 } },
      '2.4.7': { 'needs-review': { total: 1, matched: 1, precision: 1 } },
    });
    expect(Object.keys(r.precisionBySc ?? {})).toEqual([
      '1.1.1',
      '1.3.1',
      '1.4.3',
      '2.4.3',
      '2.4.7',
    ]);
    expect(r.questionsPerPage).toEqual({
      pages: 3,
      pagesWithQuestions: 3,
      questions: 4,
      mean: 1.333,
      max: 2,
      maxPage: 'static/img.html',
    });
    expect(r.instanceRecall).toEqual({ expected: 3, matched: 3, recall: 1, pageLevel: 0 });
    expect(r.issueTypeRecall).toEqual({ expected: 3, matched: 3, recall: 1 });

    const md = benchmarkToMarkdown(r);
    expect(md).toContain('| Precision of `likely` (reporting only) | 33.3% (1/3) |');
    expect(md).toContain('| Precision of `needs-review` (reporting only) | 50.0% (2/4) |');
    expect(md).toContain(
      '| Review questions per page | mean 1.33, max 2 (`static/img.html`); 4 on 3 of 3 pages |',
    );
    expect(md).toContain('| Instance recall | 100.0% (3/3) |');
    expect(md).toContain('| Recall by issue type | 100.0% (3/3) |');
    expect(md).toContain('## Precision by tier');
    expect(md).toContain('no threshold fails CI yet');
    expect(md).toContain('| likely | 33.3% | 1/3 | 1 | 1 |');
    expect(md).toContain('| 1.4.3 | Contrast (Minimum) | – | 0.0% (0/2) | 0.0% (0/1) |');
  });

  it('counts instance recall only for issues that name an element, and types per page and criterion', () => {
    const page: ExpectedPage = {
      page: 'external/contrast.html',
      title: 'contrast',
      correctPattern: false,
      scope: ['1.4.3'],
      issues: [
        { id: 'c#page', wcag: ['1.4.3'], selector: '*', layer: 'static', description: 'any' },
        { id: 'c#a', wcag: ['1.4.3'], selector: '#a', layer: 'static', description: 'a' },
        { id: 'c#b', wcag: ['1.4.3'], selector: '#b', layer: 'static', description: 'b' },
      ],
    };
    const r = scoreBenchmark(
      [page],
      new Map([
        [
          page.page,
          [
            finding(page.page, '#a', ['1.4.3'], 'likely'),
            // Outside the source's scope: not scored, but a reviewer still answers it.
            finding(page.page, '#c', ['2.4.7'], 'needs-review'),
          ],
        ],
      ]),
    );
    expect(r.recall).toBe(0.667);
    expect(r.instanceRecall).toEqual({ expected: 2, matched: 1, recall: 0.5, pageLevel: 1 });
    expect(r.issueTypeRecall).toEqual({ expected: 1, matched: 1, recall: 1 });
    expect(r.outsideScope).toBe(1);
    expect(r.precisionByTier?.['needs-review'].total).toBe(0);
    expect(r.precisionByTier?.['needs-review'].precision).toBeNull();
    expect(r.questionsPerPage?.questions).toBe(1);
    expect(benchmarkToMarkdown(r)).toContain(
      '| Instance recall | 50.0% (1/2); 1 page-level issues left out |',
    );
  });

  it('tells instance-level issues from page-level ones', () => {
    expect(namesInstance({ selector: '#hero' })).toBe(true);
    expect(namesInstance({ selector: '#last-name | #country' })).toBe(true);
    expect(namesInstance({ selector: '*' })).toBe(false);
    expect(namesInstance({ selector: '#a | *' })).toBe(false);
    expect(questionsPerPage([])).toEqual({
      pages: 0,
      pagesWithQuestions: 0,
      questions: 0,
      mean: 0,
      max: 0,
      maxPage: null,
    });
  });

  it('reports null precision with no violations and zero recall with no findings', () => {
    const r = scoreBenchmark(expected, new Map());
    expect(r.recall).toBe(0);
    expect(r.violation.precision).toBeNull();
  });

  it('renders markdown with the headline numbers', () => {
    const md = benchmarkToMarkdown(
      scoreBenchmark(expected, new Map(), { label: 'empty', now: new Date(0) }),
    );
    expect(md).toContain('# Clear A11Y benchmark: empty');
    expect(md).toContain('| Recall (any tier) | 0.0% (0/3) |');
    expect(md).toContain('| 2.4.3 | Focus Order | 0.0% | 0/1 |');
    expect(md).toContain('An issue counts under every success criterion it lists');
    expect(md).toContain('| 2.4.11 |');
    expect(md).toContain('## Missed issues');
  });
});

describe('runBenchmark', () => {
  it('scans every expected page via the scanner', async () => {
    const scanned: string[] = [];
    const r = await runBenchmark({
      expected,
      baseUrl: BASE,
      scan: async (url) => {
        scanned.push(url);
        return url.endsWith('static/img.html')
          ? [finding('static/img.html', '#hero', ['1.1.1'])]
          : [];
      },
    });
    expect(scanned.sort()).toEqual([
      `${BASE}keyboard/order.html`,
      `${BASE}static/img.html`,
      `${BASE}static/ok.html`,
    ]);
    expect(r.matchedIssues).toBe(1);
    expect(r.violation.precision).toBe(1);
  });
});
