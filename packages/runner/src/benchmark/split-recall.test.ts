import { createFinding, RECALL_KINDS, type ExpectedPage, type Finding } from '@clear-a11y/core';
import {
  benchmarkToMarkdown,
  createKindTally,
  externalBenchmarkToMarkdown,
  groupsToMarkdown,
  kindLabel,
  scoreBenchmark,
  scoreExternalBenchmark,
} from './index.js';

const BASE = 'http://127.0.0.1:4000/';

const finding = (
  page: string,
  selector: string,
  wcag: string[],
  tier: Finding['tier'] = 'likely',
): Finding =>
  createFinding({
    ruleId: 'at/rule',
    wcag,
    tier,
    confidence: 0.9,
    engine: 'engine-at',
    page: { url: BASE + page },
    target: { selector },
    message: 'msg',
    ...(tier === 'needs-review' ? { question: 'q?' } : {}),
  });

const issue = (id: string, wcag: string[], selector: string, kind?: string) => ({
  id,
  wcag,
  selector,
  layer: 'at',
  description: id,
  ...(kind ? { kind } : {}),
});

// Status messages by trigger (#204) and autocomplete tokens by problem (#208).
const seeded: ExpectedPage[] = [
  {
    page: 'at/status.html',
    title: 'status',
    correctPattern: false,
    issues: [
      issue('s#1', ['4.1.3'], '#cart', 'press'),
      issue('s#2', ['4.1.3'], '#count', 'input'),
      issue('s#3', ['4.1.3'], '#filter', 'change'),
      issue('s#4', ['4.1.3'], '#sent', 'submit'),
      issue('s#5', ['4.1.3'], '#untagged'),
    ],
  },
  {
    page: 'wcag/purpose.html',
    title: 'purpose',
    correctPattern: false,
    issues: [
      issue('p#1', ['1.3.5'], '#email', 'missing'),
      issue('p#2', ['1.3.5'], '#phone', 'wrong'),
      issue('p#3', ['1.3.5'], '#postcode', 'conflicting'),
      issue('p#4', ['1.3.5'], '#name', 'missing'),
    ],
  },
  {
    page: 'static/img.html',
    title: 'img',
    correctPattern: false,
    issues: [issue('i#1', ['1.1.1'], '#hero')],
  },
];

const seededFindings = new Map<string, Finding[]>([
  [
    'at/status.html',
    [
      finding('at/status.html', '#cart', ['4.1.3']),
      finding('at/status.html', '#filter', ['4.1.3']),
      finding('at/status.html', '#untagged', ['4.1.3']),
    ],
  ],
  [
    'wcag/purpose.html',
    [
      finding('wcag/purpose.html', '#email', ['1.3.5']),
      finding('wcag/purpose.html', '#postcode', ['1.3.5'], 'needs-review'),
    ],
  ],
  ['static/img.html', [finding('static/img.html', '#hero', ['1.1.1'], 'violation')]],
]);

describe('recall by kind (#204, #208)', () => {
  it('splits recall of each tagged criterion by kind, in RECALL_KINDS order with "other" last', () => {
    const r = scoreBenchmark(seeded, seededFindings);
    expect(r.recallByKind).toEqual({
      '1.3.5': {
        missing: { expected: 2, matched: 1, recall: 0.5 },
        wrong: { expected: 1, matched: 0, recall: 0 },
        conflicting: { expected: 1, matched: 1, recall: 1 },
      },
      '4.1.3': {
        press: { expected: 1, matched: 1, recall: 1 },
        submit: { expected: 1, matched: 0, recall: 0 },
        input: { expected: 1, matched: 0, recall: 0 },
        change: { expected: 1, matched: 1, recall: 1 },
        other: { expected: 1, matched: 1, recall: 1 },
      },
    });
    expect(Object.keys(r.recallByKind?.['4.1.3'] ?? {})).toEqual([
      'press',
      'submit',
      'input',
      'change',
      'other',
    ]);
    // Untagged criteria are not split, and the totals are unchanged.
    expect(r.recallByKind?.['1.1.1']).toBeUndefined();
    expect(r.expectedIssues).toBe(10);
    expect(r.matchedIssues).toBe(6);
  });

  it('counts an issue under its primary criterion, matched only by a finding citing it', () => {
    const tally = createKindTally();
    tally.add({ wcag: ['4.1.3', '3.3.1'], kind: 'submit' }, [{ wcag: ['3.3.1'] }]);
    tally.add({ wcag: ['4.1.3'], kind: 'submit' }, [{ wcag: ['4.1.3', '3.3.1'] }]);
    tally.add({ wcag: ['3.3.1'] }, [{ wcag: ['3.3.1'] }]);
    expect(tally.summary()).toEqual({
      '4.1.3': { submit: { expected: 2, matched: 1, recall: 0.5 } },
    });
    expect(createKindTally().summary()).toEqual({});
  });

  it('leaves the field out when no issue has a kind', () => {
    const r = scoreBenchmark([seeded[2] as ExpectedPage], seededFindings);
    expect(r).not.toHaveProperty('recallByKind');
    expect(benchmarkToMarkdown(r)).not.toContain('## Recall by kind');
  });

  it('labels every kind in RECALL_KINDS, and unknown kinds by their id', () => {
    for (const [sc, kinds] of Object.entries(RECALL_KINDS))
      for (const [kind, label] of Object.entries(kinds)) expect(kindLabel(sc, kind)).toBe(label);
    expect(kindLabel('4.1.3', 'other')).toBe('Other (no kind given)');
    expect(kindLabel('2.4.6', 'vague')).toBe('vague');
  });

  it('renders a "Recall by kind" table in latest.md', () => {
    const md = benchmarkToMarkdown(scoreBenchmark(seeded, seededFindings, { now: new Date(0) }));
    expect(md).toContain('## Recall by kind');
    expect(md).toContain('| 4.1.3 | Status Messages | Typing in a field (`input`) | 0.0% | 0/1 |');
    expect(md).toContain(
      '| 1.3.5 | Identify Input Purpose | Valid token, wrong purpose (`wrong`) | 0.0% | 0/1 |',
    );
    expect(md).toContain(
      '| 4.1.3 | Status Messages | Other (no kind given) (`other`) | 100.0% | 1/1 |',
    );
    // After recall by criterion, before the tier section.
    expect(md.indexOf('## Recall by kind')).toBeGreaterThan(
      md.indexOf('## Recall by WCAG success criterion'),
    );
    expect(md.indexOf('## Recall by kind')).toBeLessThan(md.indexOf('## Precision by tier'));
  });
});

// W3C ACT examples grouped by whether their rule needs human judgment (#187).
const act: ExpectedPage[] = [
  {
    page: 'testcases/23a2a8/f1.html',
    title: 'Image has non-empty accessible name: Failed Example 1',
    correctPattern: false,
    scope: ['1.1.1'],
    group: 'objective',
    issues: [issue('act/23a2a8/f1', ['1.1.1'], '*')],
  },
  {
    page: 'testcases/23a2a8/p1.html',
    title: 'Image has non-empty accessible name: Passed Example 1',
    correctPattern: true,
    scope: ['1.1.1'],
    group: 'objective',
    issues: [],
  },
  {
    page: 'testcases/qt1vmo/f1.html',
    title: 'Image accessible name is descriptive: Failed Example 1',
    correctPattern: false,
    scope: ['1.1.1'],
    group: 'subjective',
    issues: [issue('act/qt1vmo/f1', ['1.1.1'], '*')],
  },
  {
    page: 'testcases/b49b2e/f1.html',
    title: 'Heading is descriptive: Failed Example 1',
    correctPattern: false,
    scope: ['2.4.6'],
    group: 'subjective',
    issues: [issue('act/b49b2e/f1', ['2.4.6'], '*')],
  },
  {
    page: 'testcases/b49b2e/p1.html',
    title: 'Heading is descriptive: Passed Example 1',
    correctPattern: true,
    scope: ['2.4.6'],
    group: 'subjective',
    issues: [],
  },
];

const actFindings = new Map<string, Finding[]>([
  [
    'testcases/23a2a8/f1.html',
    [finding('testcases/23a2a8/f1.html', 'img', ['1.1.1'], 'violation')],
  ],
  ['testcases/23a2a8/p1.html', []],
  [
    'testcases/qt1vmo/f1.html',
    [finding('testcases/qt1vmo/f1.html', 'img', ['1.1.1'], 'needs-review')],
  ],
  ['testcases/b49b2e/f1.html', []],
  ['testcases/b49b2e/p1.html', [finding('testcases/b49b2e/p1.html', 'h1', ['2.4.6'])]],
]);

describe('results by page group (#187)', () => {
  it('scores each group on its own, exactly like the whole run', () => {
    const r = scoreBenchmark(act, actFindings, { now: new Date(0) });
    expect(Object.keys(r.byGroup ?? {})).toEqual(['objective', 'subjective']);
    const o = r.byGroup?.objective;
    const s = r.byGroup?.subjective;
    expect(o).toMatchObject({
      pages: 2,
      correctPatternPages: 1,
      expectedIssues: 1,
      matchedIssues: 1,
      recall: 1,
      violation: { total: 1, truePositive: 1, falsePositive: 0, precision: 1 },
      correctPatternNoise: 0,
      correctPatternPagesWithNoise: 0,
    });
    expect(s).toMatchObject({
      pages: 3,
      correctPatternPages: 1,
      expectedIssues: 2,
      matchedIssues: 1,
      recall: 0.5,
      violation: { total: 0, precision: null },
      correctPatternNoise: 1,
      correctPatternPagesWithNoise: 1,
      bySc: {
        '1.1.1': { expected: 1, matched: 1, recall: 1 },
        '2.4.6': { expected: 1, matched: 0, recall: 0 },
      },
    });
    expect(s?.precisionByTier['needs-review']).toMatchObject({ total: 1, matched: 1 });
    expect(s?.precisionByTier.likely).toMatchObject({ total: 1, matched: 0, precision: 0 });
    // The groups add up to the whole run.
    expect((o?.expectedIssues ?? 0) + (s?.expectedIssues ?? 0)).toBe(r.expectedIssues);
    expect((o?.matchedIssues ?? 0) + (s?.matchedIssues ?? 0)).toBe(r.matchedIssues);
    expect((o?.pages ?? 0) + (s?.pages ?? 0)).toBe(r.pages);
  });

  it('leaves pages without a group out of every group, and the field out with no groups', () => {
    const r = scoreBenchmark([...act, ...seeded], new Map([...actFindings, ...seededFindings]));
    expect(r.byGroup?.objective?.pages).toBe(2);
    expect(r.byGroup?.subjective?.pages).toBe(3);
    expect(r.pages).toBe(8);
    expect(scoreBenchmark(seeded, seededFindings)).not.toHaveProperty('byGroup');
    expect(groupsToMarkdown(scoreBenchmark(seeded, seededFindings))).toEqual([]);
  });

  it('renders a group table and recall by criterion per group', () => {
    const md = groupsToMarkdown(scoreBenchmark(act, actFindings), 'Results by group: ACT').join(
      '\n',
    );
    expect(md).toContain('## Results by group: ACT');
    expect(md).toContain(
      '| Subjective: the outcome needs human judgment | 3 (1) | 50.0% (1/2) | n/a (0/0) | 0.0% (0/1) | 100.0% (1/1) | 1 of 1 pages (1 findings) |',
    );
    expect(md).toContain(
      '| Objective: a tool can decide the outcome | 2 (1) | 100.0% (1/1) | 100.0% (1/1) |',
    );
    expect(md).toContain('| SC | Title | objective recall | subjective recall |');
    expect(md).toContain('| 2.4.6 | Headings and Labels | – | 0.0% (0/1) |');
  });

  it("shows each external source's groups in the external report", () => {
    const r = scoreExternalBenchmark(
      [
        {
          source: {
            id: 'act-rules',
            name: 'W3C ACT Rules test cases',
            url: 'https://www.w3.org/WAI/standards-guidelines/act/rules/',
            issueList: 'https://www.w3.org/WAI/content-assets/wcag-act-rules/testcases.json',
            license: 'W3C',
            licenseFile: 'LICENSE.md',
            version: 'test',
            retrieved: '2026-12-21',
            siteDir: 'site',
            method: 'test',
          },
          pages: act,
          excluded: [],
        },
      ],
      new Map([['act-rules', actFindings]]),
      { now: new Date(0) },
    );
    expect(r.sources[0]?.result.byGroup?.subjective?.recall).toBe(0.5);
    expect(r.overall.byGroup?.objective?.recall).toBe(1);
    const md = externalBenchmarkToMarkdown(r);
    expect(md).toContain('## Results by group: W3C ACT Rules test cases');
    expect(md).toContain('| Subjective: the outcome needs human judgment | 3 (1) | 50.0% (1/2) |');
  });
});
