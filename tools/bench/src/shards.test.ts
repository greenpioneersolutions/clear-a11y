import {
  createFinding,
  type ExpectedPage,
  type Finding,
  type IncompletePage,
  type ScanResult,
} from '@clear-a11y/core';
import { createGapTally, scoreBenchmark, shardExpected } from '@clear-a11y/runner';
import {
  mergeShards,
  settledOfShards,
  SHARD_KIND,
  SHARD_VERSION,
  type BenchShardFile,
} from './shards.js';

const BASE = 'http://127.0.0.1:4000/';
const NOW = new Date(0);

const finding = (
  page: string,
  selector: string,
  wcag: string[],
  tier: Finding['tier'],
  engine = 'engine-static',
  state = 'default',
) =>
  createFinding({
    ruleId: `${engine.replace('engine-', '')}/rule-${selector.replace(/\W/g, '')}`,
    wcag,
    tier,
    confidence: 0.9,
    engine,
    page: { url: BASE + page, state },
    target: { selector },
    message: `${selector} on ${page}`,
    ...(tier === 'needs-review' ? { question: 'Is it?' } : {}),
  });

const issue = (id: string, wcag: string[], selector: string, layer: string) => ({
  id,
  wcag,
  selector,
  layer,
  description: id,
});

// Flat pages, correct-pattern pages and a page set (a folder inside an area), in file order.
const expected: ExpectedPage[] = [
  {
    page: 'at/label.html',
    title: 'label',
    correctPattern: false,
    issues: [issue('label#1', ['1.3.1', '4.1.2'], '#email', 'at')],
  },
  { page: 'at/label-ok.html', title: 'label ok', correctPattern: true, issues: [] },
  {
    page: 'at/titles/a.html',
    title: 'a',
    correctPattern: false,
    issues: [issue('titles#1', ['2.4.2'], 'title', 'at')],
  },
  { page: 'at/titles/b.html', title: 'b', correctPattern: false, issues: [] },
  {
    page: 'keyboard/escape.html',
    title: 'escape',
    correctPattern: false,
    // A kind (split recall, #204/#208) and a group (#187) are scored on the merged set too.
    group: 'objective',
    issues: [
      { ...issue('escape#1', ['2.1.2'], '#dialog', 'keyboard'), kind: 'trap' },
      issue('escape#2', ['2.4.7'], '#close', 'keyboard'),
    ],
  },
  {
    page: 'keyboard/escape-ok.html',
    title: 'escape ok',
    correctPattern: true,
    group: 'objective',
    issues: [],
  },
  {
    page: 'static/img.html',
    title: 'img',
    correctPattern: false,
    issues: [issue('img#1', ['1.1.1'], '#hero | #logo', 'static')],
  },
  {
    page: 'visual/contrast.html',
    title: 'contrast',
    correctPattern: false,
    group: 'subjective',
    issues: [issue('contrast#1', ['1.4.3'], '#muted', 'visual')],
  },
  {
    page: 'visual/contrast-ok.html',
    title: 'contrast ok',
    correctPattern: true,
    group: 'subjective',
    issues: [],
  },
];

// What each page's scan reported: matches, misses, false positives, unmatched likely and
// needs-review findings, and noise on correct-pattern pages.
const findings: Record<string, Finding[]> = {
  'at/label.html': [
    finding('at/label.html', '#email', ['1.3.1'], 'violation', 'engine-at'),
    finding('at/label.html', '#name', ['3.3.2'], 'needs-review', 'engine-at'),
  ],
  'at/label-ok.html': [finding('at/label-ok.html', '#name', ['3.3.2'], 'likely', 'engine-at')],
  'at/titles/a.html': [finding('at/titles/a.html', 'title', ['2.4.2'], 'likely', 'engine-at')],
  'at/titles/b.html': [],
  'keyboard/escape.html': [
    finding('keyboard/escape.html', '#dialog', ['2.1.2'], 'violation', 'engine-keyboard'),
    finding('keyboard/escape.html', '#dialog', ['2.1.2'], 'likely', 'engine-keyboard', 'menu'),
    finding('keyboard/escape.html', '#overlay', ['2.4.3'], 'likely', 'engine-keyboard'),
  ],
  'keyboard/escape-ok.html': [],
  'static/img.html': [finding('static/img.html', '#banner', ['1.4.3'], 'violation')],
  'visual/contrast.html': [
    finding('visual/contrast.html', '#muted', ['1.4.3'], 'likely', 'engine-visual'),
  ],
  'visual/contrast-ok.html': [
    finding('visual/contrast-ok.html', '#note', ['1.4.3'], 'needs-review', 'engine-visual'),
  ],
};

// A scan result per page, for the gap tally: some pages report gaps.
const scanOf = (page: string): Pick<ScanResult, 'pages' | 'incompletePages'> => {
  const url = BASE + page;
  const gaps: IncompletePage[] = [];
  if (page.startsWith('at/'))
    gaps.push({
      url,
      state: 'default',
      viewport: 'desktop',
      engine: 'engine-at',
      reason: 'time-budget',
    });
  if (page.startsWith('keyboard/'))
    gaps.push({
      url,
      state: 'menu',
      viewport: 'desktop',
      engine: 'engine-keyboard',
      reason: 'cap',
      ruleId: 'keyboard/focus-order',
    });
  return {
    pages: [{ url, viewport: 'desktop', states: ['default', 'menu'] }],
    incompletePages: gaps,
  };
};

const pageOf = (u: string) => (u.startsWith(BASE) ? u.slice(BASE.length) : u);

/** One unsharded run over every page. */
function unsharded() {
  const tally = createGapTally({ pageOf });
  for (const p of expected) tally.add(scanOf(p.page));
  const byPage = new Map(expected.map((p) => [p.page, findings[p.page] ?? []]));
  return { ...scoreBenchmark(expected, byPage, { now: NOW }), gaps: tally.summary() };
}

/** What shard `index` of `total` writes, through JSON like the real shard file. */
function shardFile(index: number, total: number): BenchShardFile {
  const pages = shardExpected(expected, { index, total });
  const tally = createGapTally({ pageOf });
  for (const p of pages) tally.add(scanOf(p.page));
  const file: BenchShardFile = {
    kind: SHARD_KIND,
    version: SHARD_VERSION,
    shard: { index, total },
    options: {},
    pages: pages.map((p) => p.page),
    findingsByPage: Object.fromEntries(pages.map((p) => [p.page, findings[p.page] ?? []])),
    gaps: tally.summary(),
  };
  return JSON.parse(JSON.stringify(file)) as BenchShardFile;
}

const shardFiles = (total: number) =>
  Array.from({ length: total }, (_, i) => shardFile(i + 1, total));

describe('shardExpected', () => {
  it('puts every page in exactly one shard and keeps page sets together', () => {
    for (const total of [1, 2, 3, 4, 9, 12]) {
      const shards = Array.from({ length: total }, (_, i) =>
        shardExpected(expected, { index: i + 1, total }).map((p) => p.page),
      );
      expect(shards.flat().sort()).toEqual(expected.map((p) => p.page).sort());
      const withSet = shards.filter((s) => s.some((p) => p.startsWith('at/titles/')));
      expect(withSet).toHaveLength(1);
      expect(withSet[0]).toEqual(expect.arrayContaining(['at/titles/a.html', 'at/titles/b.html']));
    }
  });

  it('deals the units out in file order and keeps that order in each shard', () => {
    // Units: label, label-ok, titles/ (a and b), escape, escape-ok, img, contrast, contrast-ok.
    expect(shardExpected(expected, { index: 1, total: 3 }).map((p) => p.page)).toEqual([
      'at/label.html',
      'keyboard/escape.html',
      'visual/contrast.html',
    ]);
    expect(shardExpected(expected, { index: 3, total: 3 }).map((p) => p.page)).toEqual([
      'at/titles/a.html',
      'at/titles/b.html',
      'static/img.html',
    ]);
  });

  it('rejects a shard outside 1..total', () => {
    expect(() => shardExpected(expected, { index: 0, total: 3 })).toThrow(/1 <= index <= total/);
    expect(() => shardExpected(expected, { index: 4, total: 3 })).toThrow(/1 <= index <= total/);
  });
});

describe('mergeShards', () => {
  it('equals an unsharded run, whatever the number of shards', () => {
    const whole = unsharded();
    // The fixture exercises every part of the result.
    expect(whole.matched?.length).toBeGreaterThan(0);
    expect(whole.missed.length).toBeGreaterThan(0);
    expect(whole.falsePositives.length).toBeGreaterThan(0);
    expect(whole.unmatchedFindings?.length).toBeGreaterThan(0);
    expect(whole.correctPatternNoise.length).toBeGreaterThan(0);
    expect(whole.precisionByTier?.likely.total).toBeGreaterThan(0);
    expect(whole.questionsPerPage?.questions).toBeGreaterThan(0);
    expect(whole.recallByKind).toBeDefined();
    expect(whole.byGroup).toBeDefined();
    expect(whole.gaps.entries.length).toBeGreaterThan(1);
    for (const total of [1, 2, 3, 4, 9]) {
      const merged = mergeShards(expected, shardFiles(total), { now: NOW });
      expect(merged.result, `${total} shard(s)`).toEqual(whole);
    }
  });

  it('computes precision, recall and noise on the merged set, not as an average of shards', () => {
    const merged = mergeShards(expected, shardFiles(3), { now: NOW }).result;
    // 4 of the 6 expected issues are matched; 2 of the 3 violations match an issue.
    expect(merged.recall).toBe(0.667);
    expect(merged.violation).toEqual({
      total: 3,
      truePositive: 2,
      falsePositive: 1,
      precision: 0.667,
    });
    expect(merged.correctPatternPagesWithNoise).toBe(2);
    expect(merged.gaps?.scans).toBe(expected.length);
    // The reporting-only metrics (#187) come from the merged set too.
    expect(merged.precisionByTier).toEqual({
      violation: { total: 3, matched: 2, unmatched: 1, onCorrectPatternPages: 0, precision: 0.667 },
      likely: { total: 5, matched: 3, unmatched: 1, onCorrectPatternPages: 1, precision: 0.6 },
      'needs-review': {
        total: 2,
        matched: 0,
        unmatched: 1,
        onCorrectPatternPages: 1,
        precision: 0,
      },
    });
    expect(merged.questionsPerPage).toEqual({
      pages: expected.length,
      pagesWithQuestions: 2,
      questions: 2,
      mean: 0.222,
      max: 1,
      maxPage: 'at/label.html',
    });
    expect(merged.instanceRecall).toEqual({ expected: 6, matched: 4, recall: 0.667, pageLevel: 0 });
    expect(merged.issueTypeRecall).toEqual({ expected: 6, matched: 4, recall: 0.667 });
    // Split recall (#204, #208) and page groups (#187) come from the merged set too.
    expect(merged.recallByKind).toEqual({
      '2.1.2': { trap: { expected: 1, matched: 1, recall: 1 } },
    });
    expect(merged.byGroup?.objective).toMatchObject({
      pages: 2,
      expectedIssues: 2,
      matchedIssues: 1,
      recall: 0.5,
      correctPatternNoise: 0,
    });
    expect(merged.byGroup?.subjective).toMatchObject({
      pages: 2,
      expectedIssues: 1,
      matchedIssues: 1,
      recall: 1,
      correctPatternNoise: 1,
    });
  });

  it('joins findings reported on a page of another shard', () => {
    const files = shardFiles(2);
    const [one, two] = files as [BenchShardFile, BenchShardFile];
    const page = two.pages[0] as string;
    one.findingsByPage[page] = [
      ...(one.findingsByPage[page] ?? []),
      finding(page, '#elsewhere', ['2.4.4'], 'violation'),
    ];
    const merged = mergeShards(expected, files, { now: NOW }).result;
    expect(merged.falsePositives.map((f) => `${f.page} ${f.selector}`)).toContain(
      `${page} #elsewhere`,
    );
  });

  it('carries the separately scored layers from the shard that ran them', () => {
    const files = shardFiles(2);
    const repo = { recall: 1 } as unknown as BenchShardFile['repo'];
    (files[0] as BenchShardFile).repo = repo;
    expect(mergeShards(expected, files, { now: NOW }).repo).toBe(repo);
  });

  it('refuses a missing, repeated or mismatched shard instead of reporting lower recall', () => {
    const [one, two, three] = shardFiles(3) as [BenchShardFile, BenchShardFile, BenchShardFile];
    expect(() => mergeShards(expected, [one, three])).toThrow(/shards 1, 2, 3 of 3 once each/);
    expect(() => mergeShards(expected, [one, two, two, three])).toThrow(/once each/);
    expect(() => mergeShards(expected, [one, two, shardFile(2, 2)])).toThrow(/disagree/);
    expect(() =>
      mergeShards(expected, [one, two, { ...three, options: { filter: 'at/' } }]),
    ).toThrow(/different options/);
    expect(() => mergeShards(expected, [one, two, { ...three, pages: [] }])).toThrow(
      /not scanned: .*static\/img\.html/,
    );
    expect(() => mergeShards(expected.slice(1), [one, two, three])).toThrow(
      /not expected: at\/label\.html/,
    );
    expect(() => mergeShards(expected, [])).toThrow(/no shard files/);
  });
});

describe('settledOfShards', () => {
  const record = (page: string, selector: string) => ({
    page,
    state: 'default',
    viewport: 'desktop',
    selector,
    tier: 'violation' as const,
    reason: 'hit-area',
  });

  it("joins every shard's resolved target-size record by page, in shard order", () => {
    const [one, two] = shardFiles(2) as [BenchShardFile, BenchShardFile];
    one.targetSizeSettled = { 'visual/a.html': [record('visual/a.html', '#2')] };
    two.targetSizeSettled = {
      'visual/a.html': [record('visual/a.html', '#1')],
      'visual/b.html': [record('visual/b.html', '#3')],
    };
    const merged = settledOfShards([two, one]);
    expect([...merged].map(([p, rs]) => [p, rs.map((r) => r.selector)])).toEqual([
      ['visual/a.html', ['#2', '#1']],
      ['visual/b.html', ['#3']],
    ]);
  });

  it('adds nothing for shard files written before the record existed, and never changes the score', () => {
    const files = shardFiles(2);
    expect(settledOfShards(files).size).toBe(0);
    const withRecord = files.map((f) => ({
      ...f,
      targetSizeSettled: { 'visual/a.html': [record('visual/a.html', '#x')] },
    }));
    expect(mergeShards(expected, withRecord, { now: NOW }).result).toEqual(
      mergeShards(expected, files, { now: NOW }).result,
    );
  });
});
