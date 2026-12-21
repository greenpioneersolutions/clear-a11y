import { createFinding, type ExternalSuite, type Finding } from '@clear-a11y/core';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  externalBenchmarkToMarkdown,
  externalGaps,
  externalPages,
  loadExpected,
  loadExternalSuites,
  offlineEgress,
  scoreBenchmark,
  scoreExternalBenchmark,
} from './index.js';

const finding = (
  page: string,
  wcag: string[],
  tier: Finding['tier'] = 'violation',
  engine = 'engine-static',
  selector = 'img',
) =>
  createFinding({
    ruleId: `${engine.replace('engine-', '')}/rule-${wcag[0]}`,
    wcag,
    tier,
    confidence: 0.9,
    engine,
    page: { url: `http://127.0.0.1:4000/${page}` },
    target: { selector },
    message: 'msg',
    ...(tier === 'needs-review' ? { question: 'q?' } : {}),
  });

const source = (id: string): ExternalSuite['source'] => ({
  id,
  name: `Source ${id}`,
  url: `https://example.org/${id}`,
  issueList: `https://example.org/${id}/list`,
  license: 'MIT',
  licenseFile: 'LICENSE',
  version: 'v1',
  retrieved: '2026-12-05',
  siteDir: 'site',
  method: 'test',
});

const act: ExternalSuite = {
  source: source('act'),
  excluded: [{ item: 'rule x', reason: 'maps to no WCAG criterion' }],
  pages: [
    {
      page: 'failed.html',
      title: 'Image has name: Failed Example 1',
      correctPattern: false,
      scope: ['1.1.1'],
      issues: [
        {
          id: 'act/img/failed-1',
          wcag: ['1.1.1'],
          selector: '*',
          layer: 'static',
          description: 'img no alt',
        },
      ],
    },
    {
      page: 'passed.html',
      title: 'Image has name: Passed Example 1',
      correctPattern: true,
      scope: ['1.1.1'],
      issues: [],
    },
  ],
};
const gov: ExternalSuite = {
  source: source('gov'),
  excluded: [],
  pages: [
    {
      page: 'tests/a.html',
      title: 'a',
      correctPattern: false,
      issues: [
        {
          id: 'gov/a',
          wcag: ['2.4.7'],
          selector: '*',
          layer: 'keyboard',
          description: 'focus not visible',
        },
      ],
    },
  ],
};

describe('scoreBenchmark with a page scope', () => {
  it('keeps findings outside the scope out of precision and noise, and counts them apart', () => {
    const findings = new Map([
      // in scope and matching: true positive
      ['failed.html', [finding('failed.html', ['1.1.1']), finding('failed.html', ['2.4.2'])]],
      // in scope on a passing page: noise; out of scope (no <title> in an ACT fragment): not noise
      [
        'passed.html',
        [finding('passed.html', ['1.1.1'], 'needs-review'), finding('passed.html', ['2.4.2'])],
      ],
    ]);
    const r = scoreBenchmark(act.pages, findings, { now: new Date(0) });
    expect(r.recall).toBe(1);
    expect(r.violation).toEqual({ total: 1, truePositive: 1, falsePositive: 0, precision: 1 });
    expect(r.correctPatternNoise).toHaveLength(1);
    expect(r.correctPatternPagesWithNoise).toBe(1);
    expect(r.outsideScope).toBe(2);
    expect(r.findings.total).toBe(2);
  });

  it('leaves seeded results (no scope) as they were, without an outsideScope field', () => {
    const r = scoreBenchmark(
      gov.pages,
      new Map([['tests/a.html', [finding('tests/a.html', ['1.4.3'])]]]),
    );
    expect(r.falsePositives).toHaveLength(1);
    expect(r).not.toHaveProperty('outsideScope');
    expect(r.correctPatternPagesWithNoise).toBe(0);
  });
});

describe('scoreExternalBenchmark', () => {
  const findingsBySource = new Map([
    [
      'act',
      new Map([
        ['failed.html', [finding('failed.html', ['1.1.1'])]],
        ['passed.html', []],
      ]),
    ],
    ['gov', new Map([['tests/a.html', [finding('tests/a.html', ['1.4.3'])]]])],
  ]);

  it('scores each source on its own and all together, with prefixed page paths', () => {
    const r = scoreExternalBenchmark([act, gov], findingsBySource, {
      now: new Date(0),
      label: 'x',
    });
    expect(r.suite).toBe('external');
    expect(r.sources.map((s) => [s.source.id, s.result.recall, s.excluded])).toEqual([
      ['act', 1, 1],
      ['gov', 0, 0],
    ]);
    expect(r.overall.expectedIssues).toBe(2);
    expect(r.overall.matchedIssues).toBe(1);
    expect(r.overall.missed.map((m) => m.page)).toEqual(['gov/tests/a.html']);
    expect(r.overall.falsePositives.map((f) => f.page)).toEqual(['gov/tests/a.html']);
    expect(r.overall.bySc).toEqual({
      '1.1.1': { expected: 1, matched: 1, recall: 1 },
      '2.4.7': { expected: 1, matched: 0, recall: 0 },
    });
  });

  it('filters on the prefixed path and drops sources with no pages left', () => {
    const r = scoreExternalBenchmark([act, gov], findingsBySource, { filter: 'gov/' });
    expect(r.sources.map((s) => s.source.id)).toEqual(['gov']);
    expect(r.overall.pages).toBe(1);
  });

  it('ranks misses by success criterion and renders a stable report', () => {
    const r = scoreExternalBenchmark([act, gov], new Map(), { now: new Date(0) });
    expect(externalGaps(r).map((g) => [g.sc, g.missed, g.bySource])).toEqual([
      ['1.1.1', 1, { act: 1 }],
      ['2.4.7', 1, { gov: 1 }],
    ]);
    const md = externalBenchmarkToMarkdown(r);
    expect(md).toContain(
      '| **All external sources** | 3 (1) | 0.0% (0/2) | n/a (0/0) | 0 of 1 pages (0 findings) | 0 | 1 |',
    );
    expect(md).toContain('| 1 | 1.1.1 | Non-text Content | 1/1 | act 1 |');
    expect(md).toContain('## Recall by WCAG success criterion');
    expect(md).toContain('## Reporting-only metrics (all sources)');
    expect(md).toContain('| Precision of `likely` (reporting only) | n/a (0/0) |');
    expect(md).toContain('## Precision by tier');
  });
});

describe('per-criterion credit and per-page results', () => {
  const tooltip: ExternalSuite = {
    source: source('gov'),
    excluded: [],
    pages: [
      {
        page: 'tests/tooltip.html',
        title: 'tooltip',
        correctPattern: false,
        issues: [
          {
            id: 'gov/tooltip',
            wcag: ['2.1.1', '1.4.13'],
            selector: '*',
            layer: 'states',
            description: 'tooltip only on hover',
          },
        ],
      },
      {
        page: 'tests/a.html',
        title: 'a',
        correctPattern: false,
        issues: [
          {
            id: 'gov/a',
            wcag: ['2.4.7'],
            selector: '*',
            layer: 'keyboard',
            description: 'focus not visible',
          },
        ],
      },
    ],
  };
  const r = scoreExternalBenchmark(
    [tooltip],
    new Map([
      [
        'gov',
        new Map([
          [
            'tests/tooltip.html',
            [finding('tests/tooltip.html', ['1.4.13'], 'likely', 'engine-states')],
          ],
        ]),
      ],
    ]),
    { now: new Date(0) },
  );

  it('credits a criterion only when a matching finding cites it', () => {
    expect(r.overall.matchedIssues).toBe(1);
    expect(r.overall.bySc).toEqual({
      '1.4.13': { expected: 1, matched: 1, recall: 1 },
      '2.1.1': { expected: 1, matched: 0, recall: 0 },
      '2.4.7': { expected: 1, matched: 0, recall: 0 },
    });
    // 2.1.1 is a gap even though its issue was matched (through 1.4.13).
    expect(externalGaps(r).map((g) => [g.sc, g.missed, g.expected])).toEqual([
      ['2.1.1', 1, 1],
      ['2.4.7', 1, 1],
    ]);
  });

  it('reports found and missed issues per page, with the rule that earned each match', () => {
    expect(externalPages(r)).toEqual([
      {
        page: 'gov/tests/a.html',
        expected: 1,
        found: 0,
        rules: [],
        missed: ['2.4.7'],
        uncited: [],
      },
      {
        page: 'gov/tests/tooltip.html',
        expected: 1,
        found: 1,
        rules: ['states/rule-1.4.13'],
        missed: [],
        uncited: ['2.1.1'],
      },
    ]);
    const md = externalBenchmarkToMarkdown(r);
    expect(md).toContain('## Results by page');
    expect(md).toContain('| `gov/tests/tooltip.html` | 1/1 | states/rule-1.4.13 | – | 2.1.1 |');
    expect(md).toContain('| `gov/tests/a.html` | 0/1 | – | 2.4.7 | – |');
  });

  it('says when a stored result predates per-page results', () => {
    const { matched: _matched, ...old } = r.overall;
    expect(externalBenchmarkToMarkdown({ ...r, overall: old })).toContain(
      'Not recorded (this result predates per-page results)',
    );
  });
});

describe('loadExternalSuites', () => {
  it('validates suites, matches ids to file names and selects sources', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ext-'));
    await writeFile(join(dir, 'act.json'), JSON.stringify(act));
    await writeFile(join(dir, 'gov.json'), JSON.stringify(gov));
    expect((await loadExternalSuites(dir)).map((s) => s.source.id)).toEqual(['act', 'gov']);
    expect((await loadExternalSuites(dir, ['gov'])).map((s) => s.source.id)).toEqual(['gov']);
    await expect(loadExternalSuites(dir, ['nope'])).rejects.toThrow(/unknown external source/);
    await writeFile(join(dir, 'other.json'), JSON.stringify(gov));
    await expect(loadExternalSuites(dir)).rejects.toThrow(/must match the file name/);
  });
});

describe('offlineEgress', () => {
  it('allows the local fixture server and refuses every host name without a lookup', async () => {
    const policy = offlineEgress('http://127.0.0.1:4000');
    expect(policy.allowlist).toHaveLength(1);
    await expect(policy.lookup?.('www.youtube.com')).rejects.toThrow(/offline benchmark/);
  });
});

describe('loadExpected (seeded suite)', () => {
  it('never reads the external suites', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'seeded-'));
    await mkdir(join(dir, 'static'));
    await mkdir(join(dir, 'external'));
    await writeFile(join(dir, 'static', 'img.json'), JSON.stringify(gov.pages[0]));
    await writeFile(join(dir, 'external', 'gov.json'), JSON.stringify(gov));
    expect((await loadExpected(dir)).map((p) => p.page)).toEqual(['tests/a.html']);
  });
});
