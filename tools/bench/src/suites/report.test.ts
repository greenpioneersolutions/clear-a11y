import { createFinding, type ExpectedPage, type Finding } from '@clear-a11y/core';
import { scoreBenchmark } from '@clear-a11y/runner';
import {
  cell,
  suiteConsoleLines,
  suiteSummary,
  suiteToMarkdown,
  type SuiteRunResult,
} from './report.js';
import { parseSuiteManifest } from './suite.js';

const manifest = parseSuiteManifest({
  id: 'non-text-contrast',
  name: 'Non-text contrast (WCAG 1.4.11)',
  criterion: '1.4.11',
  description: 'Pages for 1.4.11.',
  groups: { control: 'Control boundaries', graphic: 'Graphics' },
  pages: [
    { page: 'visual/field.html', group: 'control', pattern: 'Faint field border' },
    { page: 'visual/field-ok.html', group: 'control', pattern: 'Visible field border' },
    { page: 'visual/chart.html', group: 'graphic', pattern: 'Faint chart' },
  ],
});

const expected: ExpectedPage[] = [
  {
    page: 'visual/field.html',
    title: 'Faint field',
    correctPattern: false,
    group: 'control',
    issues: [
      {
        id: 'visual/field#1',
        wcag: ['1.4.11'],
        selector: '#email',
        layer: 'visual',
        description: 'Faint border.',
      },
    ],
  },
  {
    page: 'visual/field-ok.html',
    title: 'Visible field',
    correctPattern: true,
    group: 'control',
    issues: [],
  },
  {
    page: 'visual/chart.html',
    title: 'Faint chart',
    correctPattern: false,
    group: 'graphic',
    issues: [
      {
        id: 'visual/chart#1',
        wcag: ['1.4.11'],
        selector: '#chart',
        layer: 'visual',
        description: 'Faint bars.',
      },
    ],
  },
];

const finding = (page: string, selector: string, ruleId: string): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.4.11'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-visual',
    page: { url: `http://127.0.0.1:4173/${page}` },
    target: { selector },
    message: 'Faint.',
  });

const now = new Date('2027-01-01T00:00:00Z');
const ours = scoreBenchmark(
  expected,
  new Map([
    ['visual/field.html', [finding('visual/field.html', '#email', 'visual/non-text-contrast')]],
    [
      'visual/field-ok.html',
      [finding('visual/field-ok.html', '#name | x', 'visual/non-text-contrast')],
    ],
    ['visual/chart.html', []],
  ]),
  { now },
);
const axe = scoreBenchmark(expected, new Map(expected.map((p) => [p.page, [] as Finding[]])), {
  now,
});

const run: SuiteRunResult = {
  suite: suiteSummary(manifest, expected),
  generatedAt: now.toISOString(),
  tools: [
    { id: 'clear-a11y', name: 'Clear A11Y', how: 'Every default engine.', result: ours },
    {
      id: 'axe-core',
      name: 'axe-core',
      how: 'engine-static alone.',
      result: axe,
      pageErrors: 1,
      firstError: 'visual/chart.html: engine-static: boom',
    },
    {
      id: 'ibm-equal-access',
      name: 'IBM Equal Access',
      how: 'Opt-in.',
      skipped: 'accessibility-checker-engine is not installed',
    },
  ],
  notInSuite: ['visual/other-faint.html'],
};

describe('suiteSummary', () => {
  it('counts pages and issues, overall and per group', () => {
    expect(suiteSummary(manifest, expected)).toMatchObject({
      id: 'non-text-contrast',
      criterion: '1.4.11',
      pages: 3,
      correctPatternPages: 1,
      expectedIssues: 2,
      groups: {
        control: { description: 'Control boundaries', pages: 2, expectedIssues: 1 },
        graphic: { description: 'Graphics', pages: 1, expectedIssues: 1 },
      },
    });
  });
});

describe('suiteToMarkdown', () => {
  const md = suiteToMarkdown(run, expected);

  it('has a row per tool, skipped tools included', () => {
    expect(md).toContain('| Clear A11Y | 50.0% (1/2) |');
    expect(md).toContain('| axe-core | 0.0% (0/2) |');
    expect(md).toContain('| IBM Equal Access | skipped |');
    expect(md).toContain('Skipped: accessibility-checker-engine is not installed.');
    expect(md).toContain('1 page view(s) had an engine error (first: visual/chart.html');
  });

  it('shows recall by pattern and by issue for every tool', () => {
    expect(md).toContain(
      '| control: Control boundaries | 2 | 1/1 · noise 1/1 | 0/1 · noise 0/1 | skipped |',
    );
    expect(md).toContain(
      '| `visual/field#1` | control | found (`visual/non-text-contrast`) | missed | skipped |',
    );
    expect(md).toContain('| `visual/chart#1` | graphic | missed | missed | skipped |');
  });

  it('lists findings that matched nothing, with table-safe selectors', () => {
    expect(md).toContain(
      '| Clear A11Y | `visual/field-ok.html` | correct-pattern page | `visual/non-text-contrast` | likely | `#name \\| x` |',
    );
  });

  it('names seeded pages the suite does not list yet', () => {
    expect(md).toContain('- `visual/other-faint.html`');
  });
});

describe('cell', () => {
  it('escapes backslashes before pipes, and turns line breaks into spaces', () => {
    expect(cell('a\\|b')).toBe('a\\\\\\|b');
    expect(cell('C:\\dir')).toBe('C:\\\\dir');
    expect(cell('one\r\ntwo | three')).toBe('one two \\| three');
  });
});

describe('suiteConsoleLines', () => {
  it('prints one line per tool', () => {
    const lines = suiteConsoleLines(run);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Clear A11Y: recall 50\.0% \(1\/2\)/);
    expect(lines[1]).toMatch(/1 page view\(s\) with errors$/);
    expect(lines[2]).toBe(
      'IBM Equal Access: skipped (accessibility-checker-engine is not installed)',
    );
  });
});
