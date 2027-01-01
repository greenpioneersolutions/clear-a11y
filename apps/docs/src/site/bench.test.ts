import { join } from 'node:path';
import { getSuccessCriterion } from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import { renderBenchmark, renderExternalBenchmark } from '../../scripts/lib/bench.ts';
import { buildBenchData, renderReadmeBench, type BenchData } from '../../scripts/lib/bench-data.ts';
import { readBenchFiles } from '../../scripts/lib/bench-files.ts';
import { BENCH_FIELDS, BENCH_RUNS, benchQuote, count } from './bench.ts';

// Small bench-results/ with hand-picked numbers (the same fixture as scripts/lib/bench-data.test.ts).
const fixtureRoot = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'bench');

async function load() {
  const { files, problems } = await readBenchFiles(fixtureRoot);
  expect(problems).toEqual([]);
  if (!files) throw new Error('fixture bench-results did not load');
  return { files, data: buildBenchData(files) };
}

describe('benchQuote', () => {
  it('quotes recall and precision with what they are made of and the run date', async () => {
    const { data } = await load();
    const recall = benchQuote(data, 'seeded.recall');
    expect(recall.metric).toBe('seeded.recall');
    expect(recall.value).toBe('75.0%');
    expect(recall.detail).toBe('6 of 8 expected issues');
    expect(recall.run.runDate).toBe('2026-12-14');
    expect(recall.run.runDateText).toBe('14 December 2026');
    expect(recall.run.source).toEqual({ file: 'bench-results/latest.json' });

    const precision = benchQuote(data, 'seeded.precision');
    expect(precision.value).toBe('100%');
    expect(precision.detail).toBe('5 of 5 violation findings');

    const external = benchQuote(data, 'external.recall');
    expect(external.value).toBe('80.0%');
    expect(external.detail).toBe('24 of 30 expected issues');
    expect(external.run.source).toEqual({
      file: 'bench-results/external/latest.json',
      field: 'overall',
    });
  });

  it('quotes counts and noise', async () => {
    const { data } = await load();
    expect(benchQuote(data, 'seeded.pages').value).toBe('10');
    expect(benchQuote(data, 'seeded.expectedIssues').value).toBe('8');
    expect(benchQuote(data, 'seeded.criteria').value).toBe('3');
    expect(benchQuote(data, 'seeded.noise').value).toBe('1 of 4 pages');
    expect(benchQuote(data, 'seeded.pages').detail).toBeUndefined();
    expect(count(1234567)).toBe('1,234,567');
  });

  it('fails the build for a metric that does not exist', async () => {
    const { data } = await load();
    expect(() => benchQuote(data, 'seeded')).toThrow(/use "<run>\.<field>"/);
    expect(() => benchQuote(data, 'seeded.magic')).toThrow(/use "<run>\.<field>"/);
    expect(() => benchQuote(data, 'vibes.recall')).toThrow(/use "<run>\.<field>"/);
  });

  it('fails the build for a run the results do not have, with the reason when there is one', async () => {
    const { data } = await load();
    expect(() => benchQuote(data, 'pdf.recall')).toThrow(/no "pdf" run \(veraPDF not found\)/);
    expect(() => benchQuote(data, 'seededAiMock.recall')).toThrow(/no "seededAiMock" run\.$/);
  });

  it('fails the build for a ratio with nothing to divide by', async () => {
    const { data } = await load();
    expect(() => benchQuote(data, 'repo.precision')).toThrow(/nothing to divide by \(0\/0\)/);
  });

  it('names only runs and fields that BenchData has', async () => {
    const { data } = await load();
    const runs: Array<keyof BenchData['runs']> = [...BENCH_RUNS];
    expect(runs).toContain('seeded');
    expect(runs).toContain('external');
    for (const field of BENCH_FIELDS) expect(data.runs.seeded).toHaveProperty(field);
  });
});

describe('one set of figures for the README, the coverage page and the marketing pages (#218)', () => {
  it('quotes the same seeded and external figures, with the same date, everywhere', async () => {
    const { files, data } = await load();
    const readme = renderReadmeBench(data);
    const coverage = `${renderBenchmark(files.latest, files.history, getSuccessCriterion)}\n${renderExternalBenchmark(files.external, getSuccessCriterion)}`;

    for (const metric of ['seeded.recall', 'seeded.precision', 'external.recall'] as const) {
      const q = benchQuote(data, metric);
      const field = metric.endsWith('precision') ? 'precision' : 'recall';
      // What the marketing page shows: the value, and the matched and total counts behind it.
      const ratio = `${q.value} (${q.run[field].matched}/${q.run[field].total})`;
      expect(q.run[field].ratio, metric).toBe(ratio);
      expect(readme, `README: ${metric}`).toContain(ratio);
      expect(coverage, `coverage page: ${metric}`).toContain(ratio);
      expect(readme, `README date: ${metric}`).toContain(q.run.runDate);
      expect(coverage, `coverage page date: ${metric}`).toContain(q.run.runDate);
    }
  });
});
