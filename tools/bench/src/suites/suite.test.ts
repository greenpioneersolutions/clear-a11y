import { createFinding, type ExpectedPage, type Finding } from '@clear-a11y/core';
import { findingsOnCriterion, parseSuiteManifest, suiteExpected } from './suite.js';

const manifestData = () => ({
  id: 'non-text-contrast',
  name: 'Non-text contrast (WCAG 1.4.11)',
  criterion: '1.4.11',
  description: 'Pages for 1.4.11.',
  groups: { control: 'Control boundaries', focus: 'Focus indicators' },
  pages: [
    { page: 'visual/field.html', group: 'control', pattern: 'Faint field border' },
    { page: 'visual/field-ok.html', group: 'control', pattern: 'Visible field border' },
    { page: 'keyboard/ring.html', group: 'focus', pattern: 'Faint focus ring' },
  ],
});

const seeded: ExpectedPage[] = [
  {
    page: 'visual/field.html',
    title: 'Faint field',
    correctPattern: false,
    issues: [
      {
        id: 'visual/field#1',
        wcag: ['1.4.11'],
        selector: '#email',
        layer: 'visual',
        description: 'Faint border.',
      },
      {
        id: 'visual/field#2',
        wcag: ['1.3.1'],
        selector: '#email',
        layer: 'static',
        description: 'No label.',
      },
    ],
  },
  { page: 'visual/field-ok.html', title: 'Visible field', correctPattern: true, issues: [] },
  {
    page: 'keyboard/ring.html',
    title: 'Faint ring',
    correctPattern: false,
    issues: [
      {
        id: 'keyboard/ring#1',
        wcag: ['2.4.7', '1.4.11'],
        selector: '#save',
        layer: 'keyboard',
        description: 'Faint ring.',
      },
    ],
  },
  {
    page: 'visual/other-faint.html',
    title: 'Another faint control',
    correctPattern: false,
    issues: [
      {
        id: 'visual/other-faint#1',
        wcag: ['1.4.11'],
        selector: '#x',
        layer: 'visual',
        description: 'Faint.',
      },
    ],
  },
  {
    page: 'at/unrelated.html',
    title: 'Unrelated',
    correctPattern: false,
    issues: [
      { id: 'at/unrelated#1', wcag: ['4.1.2'], selector: '#y', layer: 'at', description: 'x' },
    ],
  },
];

describe('parseSuiteManifest', () => {
  it('reads a valid suite', () => {
    const m = parseSuiteManifest(manifestData());
    expect(m.criterion).toBe('1.4.11');
    expect(m.pages.map((p) => p.group)).toEqual(['control', 'control', 'focus']);
  });

  it('refuses a missing or malformed field', () => {
    expect(() => parseSuiteManifest(null)).toThrow(/JSON object/);
    expect(() => parseSuiteManifest({ ...manifestData(), id: 'Bad Id' })).toThrow(/"id"/);
    expect(() => parseSuiteManifest({ ...manifestData(), criterion: '1.4' })).toThrow(/criterion/);
    expect(() => parseSuiteManifest({ ...manifestData(), groups: {} })).toThrow(/groups/);
    expect(() => parseSuiteManifest({ ...manifestData(), pages: [] })).toThrow(/at least one/);
  });

  it('refuses a page in an unknown group or listed twice', () => {
    const data = manifestData();
    expect(() =>
      parseSuiteManifest({
        ...data,
        pages: [{ page: 'a.html', group: 'graphic', pattern: 'x' }],
      }),
    ).toThrow(/doesn't list/);
    expect(() => parseSuiteManifest({ ...data, pages: [data.pages[0], data.pages[0]] })).toThrow(
      /listed twice/,
    );
    expect(() => parseSuiteManifest({ ...data, pages: [{ page: 'a.html' }] })).toThrow(
      /needs "page", "group" and "pattern"/,
    );
  });
});

describe('suiteExpected', () => {
  it('keeps the suite pages in order, with the group and only the criterion’s issues', () => {
    const { expected } = suiteExpected(parseSuiteManifest(manifestData()), seeded);
    expect(expected.map((p) => [p.page, p.group, p.issues.map((i) => i.id)])).toEqual([
      ['visual/field.html', 'control', ['visual/field#1']],
      ['visual/field-ok.html', 'control', []],
      ['keyboard/ring.html', 'focus', ['keyboard/ring#1']],
    ]);
    // Scored on the one criterion: the issue cites only it.
    expect(expected[2]?.issues[0]?.wcag).toEqual(['1.4.11']);
  });

  it('lists seeded barrier pages on the criterion that the suite leaves out', () => {
    const { notInSuite } = suiteExpected(parseSuiteManifest(manifestData()), seeded);
    expect(notInSuite).toEqual(['visual/other-faint.html']);
  });

  it('refuses a page with no expected entry', () => {
    const data = manifestData();
    const m = parseSuiteManifest({
      ...data,
      pages: [...data.pages, { page: 'visual/missing.html', group: 'control', pattern: 'x' }],
    });
    expect(() => suiteExpected(m, seeded)).toThrow(/visual\/missing.html has no entry/);
  });

  it('refuses a barrier page with no issue on the criterion', () => {
    const m = parseSuiteManifest({
      ...manifestData(),
      pages: [{ page: 'at/unrelated.html', group: 'control', pattern: 'x' }],
    });
    expect(() => suiteExpected(m, seeded)).toThrow(/no expected issue on 1.4.11/);
  });
});

describe('findingsOnCriterion', () => {
  const finding = (wcag: string[], selector: string): Finding =>
    createFinding({
      ruleId: 'visual/non-text-contrast',
      wcag,
      tier: 'likely',
      confidence: 0.8,
      engine: 'engine-visual',
      page: { url: 'http://127.0.0.1/visual/field.html' },
      target: { selector },
      message: 'Faint border.',
    });

  it('keeps only findings that cite the criterion, and every page key', () => {
    const byPage = new Map([
      ['visual/field.html', [finding(['1.4.11'], '#a'), finding(['1.4.3'], '#b')]],
      ['visual/field-ok.html', [finding(['1.3.1'], '#c')]],
    ]);
    const out = findingsOnCriterion(byPage, '1.4.11');
    expect(out.get('visual/field.html')?.map((f) => f.target.selector)).toEqual(['#a']);
    expect(out.get('visual/field-ok.html')).toEqual([]);
  });
});
