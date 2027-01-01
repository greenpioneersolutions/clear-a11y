/**
 * Benchmark numbers for the marketing pages (#218). A page never types a benchmark number: it asks
 * for a metric by name (`seeded.recall`) and `<BenchNumber>` (src/components/brand/BenchNumber.astro)
 * renders the value this module resolves from `src/data/bench.json`, which `docs:generate` derives
 * from the committed `bench-results/` with the same reader as the coverage page and the README's
 * BENCH block (scripts/lib/bench-data.ts). `docs:generate` also fails the build when a marketing
 * page source holds a number that looks like a benchmark result (scripts/lib/bench-guard.ts).
 *
 * Type imports only, so nothing from the build scripts ends up in the page bundle.
 */
import type { BenchData, BenchRun } from '../../scripts/lib/bench-data.ts';

/** The runs a page may quote, as named in `BenchData.runs`. */
export const BENCH_RUNS = [
  'seeded',
  'seededFinal',
  'seededAxeOnly',
  'seededAxeBaseline',
  'seededAiMock',
  'repo',
  'pdf',
  'external',
  'externalAxeOnly',
] as const satisfies ReadonlyArray<keyof BenchData['runs']>;

/**
 * What a page may quote from a run:
 * - `recall`: share of the expected issues found, any tier ("98.6%").
 * - `precision`: share of `violation` findings that were real ("100%").
 * - `pages`: pages scanned (source files for the repo layer, documents for PDFs).
 * - `expectedIssues`: issues the run expected to find.
 * - `criteria`: WCAG success criteria those issues cover.
 * - `noise`: findings on correct-pattern pages ("4 of 189 pages").
 */
export const BENCH_FIELDS = [
  'recall',
  'precision',
  'pages',
  'expectedIssues',
  'criteria',
  'noise',
] as const;

export type BenchRunKey = (typeof BENCH_RUNS)[number];
export type BenchField = (typeof BENCH_FIELDS)[number];
export type BenchMetric = `${BenchRunKey}.${BenchField}`;

/** One quotable number, with the run it comes from. */
export interface BenchQuote {
  metric: BenchMetric;
  /** The number as the page shows it: "98.6%", "981", "4 of 189 pages". */
  value: string;
  /** What the value is made of, for ratios: "708 of 718 expected issues". */
  detail?: string;
  /** The run: its date (`runDate`, `runDateText`), label and source file. */
  run: BenchRun;
}

const isRun = (s: string): s is BenchRunKey => (BENCH_RUNS as readonly string[]).includes(s);
const isField = (s: string): s is BenchField => (BENCH_FIELDS as readonly string[]).includes(s);

/** "1,234": grouped the same way on every machine, whatever its locale. */
export const count = (n: number): string => n.toLocaleString('en-US');

/**
 * Resolves `metric` against the data. Throws, and so fails the build, for a metric name that
 * doesn't exist, a run the latest results don't have (for example the PDF layer without veraPDF),
 * and a ratio with nothing to divide by: a page must not quote a number the data doesn't hold.
 */
export function benchQuote(data: BenchData, metric: string): BenchQuote {
  const dot = metric.indexOf('.');
  const runKey = dot < 0 ? metric : metric.slice(0, dot);
  const field = dot < 0 ? '' : metric.slice(dot + 1);
  if (!isRun(runKey) || !isField(field))
    throw new Error(
      `<BenchNumber metric="${metric}">: use "<run>.<field>", with a run from ${BENCH_RUNS.join(', ')} and a field from ${BENCH_FIELDS.join(', ')}.`,
    );
  const run = data.runs[runKey];
  if (!run) {
    const why = data.notMeasured[runKey];
    throw new Error(
      `<BenchNumber metric="${metric}">: bench-results has no "${runKey}" run${why ? ` (${why})` : ''}.`,
    );
  }
  const name = `${runKey}.${field}` as BenchMetric;
  switch (field) {
    case 'recall':
    case 'precision': {
      const r = run[field];
      if (r.value === null)
        throw new Error(
          `<BenchNumber metric="${metric}">: the "${runKey}" run has nothing to divide by (${r.matched}/${r.total}).`,
        );
      const what = field === 'recall' ? 'expected issues' : 'violation findings';
      return {
        metric: name,
        value: r.display,
        detail: `${count(r.matched)} of ${count(r.total)} ${what}`,
        run,
      };
    }
    case 'noise':
      return { metric: name, value: run.noise.display, run };
    default:
      return { metric: name, value: count(run[field]), run };
  }
}
