import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  benchRatio,
  buildBenchData,
  markdownTableCell,
  parseBenchmarkFile,
  parseExternalFile,
  percent,
  renderReadmeBench,
  replaceReadmeBench,
  runDateText,
  type BenchData,
} from './bench-data.ts';
import { readBenchFiles } from './bench-files.ts';

// Small bench-results/ with hand-picked numbers: test/fixtures/bench/bench-results/.
const fixtureRoot = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'bench');

async function fixtureData(): Promise<BenchData> {
  const { files, problems } = await readBenchFiles(fixtureRoot);
  expect(problems).toEqual([]);
  if (!files) throw new Error('fixture bench-results did not load');
  return buildBenchData(files);
}

describe('formatting', () => {
  it('formats percentages with one decimal, and 0 and 1 as whole numbers', () => {
    expect(percent(0.882)).toBe('88.2%');
    expect(percent(0.52)).toBe('52.0%');
    expect(percent(1)).toBe('100%');
    expect(percent(0)).toBe('0%');
  });

  it('builds ratios, with n/a when there is nothing to divide by', () => {
    expect(benchRatio(179, 203, 0.882)).toEqual({
      matched: 179,
      total: 203,
      value: 0.882,
      display: '88.2%',
      ratio: '88.2% (179/203)',
    });
    expect(benchRatio(0, 0, null)).toEqual({
      matched: 0,
      total: 0,
      value: null,
      display: 'n/a',
      ratio: 'n/a',
    });
  });

  it('escapes table cells fully: backslashes, every pipe and every line break', () => {
    expect(markdownTableCell('a | b | c')).toBe('a \\| b \\| c');
    expect(markdownTableCell('path\\to\\file')).toBe('path\\\\to\\\\file');
    // A backslash before a pipe must not cancel the pipe's escape and end the cell early.
    expect(markdownTableCell('a\\|b')).toBe('a\\\\\\|b');
    expect(markdownTableCell('one\ntwo\r\nthree\rfour')).toBe('one two three four');
  });

  it('writes run dates in UTC, whatever the locale', () => {
    expect(runDateText('2026-12-14T13:24:07.015Z')).toBe('14 December 2026');
    expect(runDateText('2026-01-05T00:00:00.000Z')).toBe('5 January 2026');
  });
});

describe('readBenchFiles', () => {
  let tmp: string | undefined;
  afterEach(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
    tmp = undefined;
  });

  it('reads every file it knows, leaves out the ones that are absent, and collects the history', async () => {
    const { files } = await readBenchFiles(fixtureRoot);
    expect(files?.latest.expectedIssues).toBe(8);
    expect(files?.final?.expectedIssues).toBe(5);
    expect(files?.axeOnly?.matchedIssues).toBe(1);
    expect(files?.baseline?.expectedIssues).toBe(4);
    expect(files?.external?.sources).toHaveLength(2);
    expect(files?.aiMock).toBeUndefined();
    expect(files?.externalAxeOnly).toBeUndefined();
    expect(files?.history.map((h) => h.name)).toEqual(['s01-axe-baseline', 'wave2']);
  });

  it('reports a missing latest.json', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'bench-'));
    const { files, problems } = await readBenchFiles(tmp);
    expect(files).toBeUndefined();
    expect(problems).toEqual([
      'bench-results/latest.json is missing: run `pnpm nx run bench:run`.',
    ]);
  });

  it('reports an invalid file instead of skipping it', async () => {
    tmp = await mkdtemp(join(tmpdir(), 'bench-'));
    await mkdir(join(tmp, 'bench-results', 'external'), { recursive: true });
    await writeFile(join(tmp, 'bench-results', 'latest.json'), '{"pages": 3}');
    await writeFile(join(tmp, 'bench-results', 'external', 'latest.json'), '{ not json');
    const { files, problems } = await readBenchFiles(tmp);
    expect(files).toBeUndefined();
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^bench-results\/latest\.json: .*generatedAt/);
    expect(problems[1]).toMatch(/^bench-results\/external\/latest\.json: not valid JSON/);
  });
});

describe('parse', () => {
  it('rejects a recall outside 0..1 and names the field', () => {
    const r = parseBenchmarkFile({
      generatedAt: '2026-12-14T13:24:07.015Z',
      pages: 1,
      correctPatternPages: 0,
      expectedIssues: 1,
      matchedIssues: 1,
      recall: 88.2,
      violation: { total: 0, truePositive: 0, falsePositive: 0, precision: null },
      findings: { total: 0 },
      bySc: {},
      byLayer: {},
      correctPatternNoise: [],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^recall: /);
  });

  it('requires the external suite marker', () => {
    const r = parseExternalFile({
      generatedAt: '2026-12-14T13:24:07.015Z',
      overall: {},
      sources: [],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/suite/);
  });
});

describe('buildBenchData', () => {
  it('lists every file it read, from the repo root', async () => {
    const data = await fixtureData();
    expect(data.version).toBe(1);
    expect(data.sources).toEqual([
      'bench-results/axe-only/final-axe-only.json',
      'bench-results/external/latest.json',
      'bench-results/final.json',
      'bench-results/latest.json',
      'bench-results/s01-axe-baseline.json',
    ]);
  });

  it('derives the headline seeded run with its date, source and noise by page', async () => {
    const { runs } = await fixtureData();
    expect(runs.seeded).toEqual({
      label: 'Clear A11Y, deterministic engines, no AI (8 issues across 3 WCAG criteria)',
      source: { file: 'bench-results/latest.json' },
      generatedAt: '2026-12-14T13:24:07.015Z',
      runDate: '2026-12-14',
      runDateText: '14 December 2026',
      pages: 10,
      expectedIssues: 8,
      criteria: 3,
      recall: { matched: 6, total: 8, value: 0.75, display: '75.0%', ratio: '75.0% (6/8)' },
      precision: { matched: 5, total: 5, value: 1, display: '100%', ratio: '100% (5/5)' },
      noise: { findings: 1, pagesWithNoise: 1, correctPages: 4, display: '1 of 4 pages' },
      byLayer: [
        { layer: 'static', name: 'Static rules (axe-core)', matched: 5, expected: 6 },
        { layer: 'visual', name: 'Visual', matched: 1, expected: 2 },
      ],
    });
  });

  it('pairs axe-core only with the run on the same issues', async () => {
    const { runs } = await fixtureData();
    expect(runs.seededAxeOnly?.label).toBe('axe-core only (5 issues)');
    expect(runs.seededAxeOnly?.recall.ratio).toBe('20.0% (1/5)');
    expect(runs.seededAxeOnly?.precision.ratio).toBe('100% (2/2)');
    expect(runs.seededAxeOnly?.noise.display).toBe('1 finding');
    expect(runs.seededAxeOnly?.runDate).toBe('2026-11-01');
    expect(runs.seededFinal?.label).toBe(
      'Clear A11Y, deterministic engines, no AI (the same 5 issues)',
    );
    expect(runs.seededFinal?.recall.ratio).toBe('80.0% (4/5)');
    expect(runs.seededFinal?.noise.display).toBe('0 findings');
    expect(runs.seededAxeBaseline?.label).toBe('axe-core only (first scan, 4 issues)');
    expect(runs.seededAxeBaseline?.recall.ratio).toBe('25.0% (1/4)');
    expect(runs.seededAiMock).toBeUndefined();
  });

  it('takes the repo layer from latest.json and records the PDF layer as not measured', async () => {
    const data = await fixtureData();
    expect(data.runs.repo?.label).toBe(
      'Repo layer (2 sample repos, 9 source files, 3 Storybook stories)',
    );
    expect(data.runs.repo?.source).toEqual({ file: 'bench-results/latest.json', field: 'repo' });
    expect(data.runs.repo?.recall.ratio).toBe('100% (4/4)');
    expect(data.runs.repo?.precision.value).toBeNull();
    expect(data.runs.repo?.noise.display).toBe('0 findings');
    expect(data.runs.pdf).toBeUndefined();
    expect(data.notMeasured).toEqual({ pdf: 'veraPDF not found' });
  });

  it('derives the external baseline overall and by source', async () => {
    const data = await fixtureData();
    expect(data.runs.external?.label).toBe(
      'External baseline: pages and issue lists we did not write (2 outside sources, 30 issues), no AI',
    );
    expect(data.runs.external?.source).toEqual({
      file: 'bench-results/external/latest.json',
      field: 'overall',
    });
    expect(data.runs.external?.recall.ratio).toBe('80.0% (24/30)');
    expect(data.runs.external?.precision.ratio).toBe('95.0% (19/20)');
    expect(data.runs.external?.noise.display).toBe('2 of 8 pages');
    expect(data.runs.externalAxeOnly).toBeUndefined();
    expect(
      data.externalSources.map((s) => [
        s.id,
        s.excluded,
        s.run.source.field,
        s.run.recall.ratio,
        s.run.precision.ratio,
      ]),
    ).toEqual([
      ['act', 3, 'sources.0', '85.0% (17/20)', '100% (10/10)'],
      ['gds', 2, 'sources.1', '70.0% (7/10)', '90.0% (9/10)'],
    ]);
  });
});

describe('README BENCH block', () => {
  it('renders the table rows and the prose from the same data', async () => {
    const md = renderReadmeBench(await fixtureData());
    expect(md).toContain(
      '| axe-core only (5 issues) | 20.0% (1/5) | 100% (2/2) | 1 finding | 2026-11-01 |',
    );
    expect(md).toContain(
      '| Clear A11Y, deterministic engines, no AI (8 issues across 3 WCAG criteria) | 75.0% (6/8) | 100% (5/5) | 1 of 4 pages | 2026-12-14 |',
    );
    expect(md).toContain(
      '| Repo layer (2 sample repos, 9 source files, 3 Storybook stories) | 100% (4/4) | n/a (no `violation` findings) | 0 findings | 2026-12-14 |',
    );
    expect(md).toContain(
      '| **External baseline:** pages and issue lists we did not write (2 outside sources, 30 issues), no AI | 80.0% (24/30) | 95.0% (19/20) | 2 of 8 pages | 2026-12-14 |',
    );
    expect(md).toContain('The PDF layer was not measured in the latest run: veraPDF not found.');
    expect(md).toContain(
      'By layer (seeded fixtures, 14 December 2026 run): Static rules (axe-core) 5/6, Visual 1/2.',
    );
    expect(md).toContain(
      'By source (14 December 2026 run): Source A 85.0% (17/20), Source B 70.0% (7/10).',
    );
    expect(md).toContain(
      'Precision of `violation` is below our 0.95 target on Source B: 90.0% (9/10).',
    );
    expect(md).toContain('[`bench-results/latest.json`](bench-results/latest.json)');
  });

  it('names a source with no `violation` findings instead of saying it meets the target', async () => {
    const data = await fixtureData();
    const [a, b] = data.externalSources;
    if (!a || !b) throw new Error('fixture needs two external sources');
    b.run.precision = benchRatio(0, 0, null);
    expect(renderReadmeBench(data)).toContain(
      'Precision of `violation` meets our 0.95 target on every source that has `violation` findings. Source B has none.',
    );
    a.run.precision = benchRatio(0, 0, null);
    const md = renderReadmeBench(data);
    expect(md).toContain('No source has `violation` findings.');
    expect(md).not.toContain('meets our 0.95 target');
  });

  it('says how many sources the external axe-core-only row covers', async () => {
    const { files } = await readBenchFiles(fixtureRoot);
    if (!files?.external) throw new Error('fixture external results did not load');
    const data = buildBenchData({ ...files, externalAxeOnly: files.external });
    expect(data.runs.externalAxeOnly?.label).toBe(
      'External baseline, axe-core layer only (2 outside sources, 30 issues)',
    );
  });

  it('orders the rows: the axe-core comparison first, the external baseline last', async () => {
    const md = renderReadmeBench(await fixtureData());
    const at = (s: string) => md.indexOf(`| ${s}`);
    expect(at('axe-core only (5 issues)')).toBeLessThan(
      at('Clear A11Y, deterministic engines, no AI (the same'),
    );
    expect(at('Clear A11Y, deterministic engines, no AI (the same')).toBeLessThan(
      at('axe-core only (first scan'),
    );
    expect(at('Clear A11Y, deterministic engines, no AI (8 issues')).toBeLessThan(at('Repo layer'));
    expect(at('Repo layer')).toBeLessThan(at('**External baseline:**'));
  });

  it('replaces only what is between the markers', () => {
    const readme = 'Intro\n\n<!-- BENCH:START -->\n\nold numbers\n\n<!-- BENCH:END -->\n\nOutro\n';
    expect(replaceReadmeBench(readme, 'new numbers')).toBe(
      'Intro\n\n<!-- BENCH:START -->\n\nnew numbers\n\n<!-- BENCH:END -->\n\nOutro\n',
    );
    expect(() => replaceReadmeBench('no markers', 'x')).toThrow(/BENCH:START/);
  });
});
