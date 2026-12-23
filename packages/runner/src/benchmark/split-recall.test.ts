import { createFinding, RECALL_KINDS, type ExpectedPage, type Finding } from '@clear-a11y/core';
import {
  benchmarkToMarkdown,
  createKindTally,
  externalBenchmarkToMarkdown,
  groupsToMarkdown,
  kindLabel,
  matchesByTier,
  scoreBenchmark,
  scoreExternalBenchmark,
  strongestTier,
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

// Name, role, value by which part is wrong (#189 item 4).
const nameRoleValue: ExpectedPage[] = [
  {
    page: 'widgets/state.html',
    title: 'state',
    correctPattern: false,
    issues: [
      issue('n#1', ['4.1.2'], '#close', 'name'),
      issue('n#2', ['4.1.2', '1.3.1'], '#email', 'name'),
      issue('n#3', ['4.1.2'], '#filter', 'role'),
      issue('n#4', ['4.1.2'], '#accordion', 'state'),
      issue('n#5', ['4.1.2'], '#tab', 'state'),
      issue('n#6', ['4.1.2'], '#volume', 'value'),
    ],
  },
];

const nameRoleValueFindings = new Map<string, Finding[]>([
  [
    'widgets/state.html',
    [
      finding('widgets/state.html', '#close', ['4.1.2'], 'violation'),
      // Cites only the second criterion: matched for recall, but not under 4.1.2's kinds.
      finding('widgets/state.html', '#email', ['1.3.1'], 'violation'),
      finding('widgets/state.html', '#filter', ['4.1.2']),
      finding('widgets/state.html', '#tab', ['4.1.2'], 'violation'),
    ],
  ],
]);

describe('4.1.2 recall by name, role, state and value (#189)', () => {
  it('lists the four kinds in report order', () => {
    expect(Object.keys(RECALL_KINDS['4.1.2'])).toEqual(['name', 'role', 'state', 'value']);
  });

  it('splits 4.1.2 recall by the part assistive technology gets wrong', () => {
    const r = scoreBenchmark(nameRoleValue, nameRoleValueFindings);
    expect(r.recallByKind?.['4.1.2']).toEqual({
      name: { expected: 2, matched: 1, recall: 0.5 },
      role: { expected: 1, matched: 1, recall: 1 },
      state: { expected: 2, matched: 1, recall: 0.5 },
      value: { expected: 1, matched: 0, recall: 0 },
    });
    expect(r.matchedIssues).toBe(4);
  });

  it('renders the 4.1.2 rows in latest.md with their labels', () => {
    const md = benchmarkToMarkdown(
      scoreBenchmark(nameRoleValue, nameRoleValueFindings, { now: new Date(0) }),
    );
    expect(md).toContain(
      '| 4.1.2 | Name, Role, Value | Name or description missing or wrong (`name`) | 50.0% | 1/2 |',
    );
    expect(md).toContain(
      '| 4.1.2 | Name, Role, Value | Role missing, wrong or hidden (`role`) | 100.0% | 1/1 |',
    );
    expect(md).toContain(
      '| 4.1.2 | Name, Role, Value | State missing, invalid or not updated (`state`) | 50.0% | 1/2 |',
    );
    expect(md).toContain(
      '| 4.1.2 | Name, Role, Value | Value missing or not updated (`value`) | 0.0% | 0/1 |',
    );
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

describe('subjective examples are "needs-review expected" (#187)', () => {
  it('picks the most certain tier among the matching findings', () => {
    expect(strongestTier(['needs-review', 'likely'])).toBe('likely');
    expect(strongestTier(['needs-review', 'violation', 'likely'])).toBe('violation');
    expect(strongestTier(['needs-review'])).toBe('needs-review');
    expect(strongestTier([])).toBeUndefined();
  });

  it('counts each matched issue once, under its best tier, per group', () => {
    const r = scoreBenchmark(act, actFindings, { now: new Date(0) });
    const o = r.byGroup?.objective;
    const s = r.byGroup?.subjective;
    expect(o?.matchedByTier).toEqual({ violation: 1, likely: 0, 'needs-review': 0 });
    expect(o?.recallWithoutNeedsReview).toBe(1);
    // The subjective image example is matched by a question on the right element: a match, and
    // left out of the recall without questions.
    expect(s?.matchedByTier).toEqual({ violation: 0, likely: 0, 'needs-review': 1 });
    expect(s?.recall).toBe(0.5);
    expect(s?.recallWithoutNeedsReview).toBe(0);
    for (const g of [o, s]) {
      const m = g?.matchedByTier;
      expect((m?.violation ?? 0) + (m?.likely ?? 0) + (m?.['needs-review'] ?? 0)).toBe(
        g?.matchedIssues,
      );
    }
  });

  it('lets a likely finding outrank a question on the same issue, and honours the page scope', () => {
    const pages: ExpectedPage[] = [
      {
        page: 'testcases/qt1vmo/f2.html',
        title: 'f2',
        correctPattern: false,
        scope: ['1.1.1'],
        group: 'subjective',
        issues: [issue('act/qt1vmo/f2', ['1.1.1'], '*')],
      },
      {
        page: 'testcases/qt1vmo/f3.html',
        title: 'f3',
        correctPattern: false,
        scope: ['1.1.1'],
        group: 'subjective',
        issues: [issue('act/qt1vmo/f3', ['1.1.1'], '*')],
      },
    ];
    const findings = new Map<string, Finding[]>([
      [
        'testcases/qt1vmo/f2.html',
        [
          finding('testcases/qt1vmo/f2.html', 'img', ['1.1.1'], 'needs-review'),
          finding('testcases/qt1vmo/f2.html', 'img', ['1.1.1'], 'likely'),
        ],
      ],
      // A violation outside the page's scope doesn't count for the issue.
      [
        'testcases/qt1vmo/f3.html',
        [finding('testcases/qt1vmo/f3.html', 'img', ['4.1.2'], 'violation')],
      ],
    ]);
    expect(matchesByTier(pages, findings)).toEqual({
      matchedByTier: { violation: 0, likely: 1, 'needs-review': 0 },
      recallWithoutNeedsReview: 0.5,
    });
    expect(matchesByTier([], new Map())).toEqual({
      matchedByTier: { violation: 0, likely: 0, 'needs-review': 0 },
      recallWithoutNeedsReview: 1,
    });
  });

  it('leaves violation precision as it was', () => {
    const r = scoreBenchmark(act, actFindings, { now: new Date(0) });
    expect(r.byGroup?.subjective?.violation).toEqual({
      total: 0,
      truePositive: 0,
      falsePositive: 0,
      precision: null,
    });
    expect(r.violation).toEqual({ total: 1, truePositive: 1, falsePositive: 0, precision: 1 });
  });

  it('shows both readings in a "Matches by tier" table', () => {
    const md = groupsToMarkdown(scoreBenchmark(act, actFindings), 'Results by group: ACT').join(
      '\n',
    );
    expect(md).toContain(
      '| Group | Matched by `violation` | Matched by `likely` | Matched only by `needs-review` | Recall (any tier) | Recall without `needs-review` |',
    );
    expect(md).toContain(
      '| Subjective: the outcome needs human judgment | 0 | 0 | 1 | 50.0% (1/2) | 0.0% (0/2) |',
    );
    expect(md).toContain(
      '| Objective: a tool can decide the outcome | 1 | 0 | 0 | 100.0% (1/1) | 100.0% (1/1) |',
    );
    // Between the group table and recall by criterion.
    expect(md.indexOf('Matches by tier')).toBeLessThan(md.indexOf('| SC | Title |'));
  });

  it('leaves the table out for results recorded before the counts existed', () => {
    const r = scoreBenchmark(act, actFindings);
    for (const g of Object.values(r.byGroup ?? {})) {
      delete g.matchedByTier;
      delete g.recallWithoutNeedsReview;
    }
    expect(groupsToMarkdown(r).join('\n')).not.toContain('Matches by tier');
  });
});
