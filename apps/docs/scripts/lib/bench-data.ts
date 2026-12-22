/**
 * The benchmark data layer (#218): one reader of the committed `bench-results/` for everything that
 * quotes a benchmark number, so the README, the coverage page and the marketing pages can't disagree.
 *
 * Pure functions only (validation, the derived `BenchData`, the README block). The file I/O is in
 * `bench-files.ts`. Nothing here imports a workspace package at runtime, so `docs:readme-bench` runs
 * without building the engines.
 */
import type { BenchmarkResult, ExternalBenchmarkResult } from '@clear-a11y/runner';
import { z } from 'zod';
import { layerName, layerRank } from './wcag.ts';

interface Ratio {
  expected: number;
  matched: number;
  recall: number;
}

/** The repo-layer block bench:run appends to latest.json. */
export interface RepoBenchmark {
  repos: number;
  files: number;
  stories?: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: {
    total: number;
    truePositive: number;
    falsePositive: number;
    precision: number | null;
  };
  findings: { total: number };
  /** Findings in correct-pattern files and stories (the name bench:run writes). */
  correctFileNoise?: unknown[];
  /** Older name for `correctFileNoise`. */
  correctPatternNoise?: unknown[];
  bySc?: Record<string, Ratio>;
  byLayer?: Record<string, Ratio>;
}

/** The PDF-layer block bench:run appends to latest.json (`skipped` without veraPDF). */
export interface PdfBenchmark {
  skipped?: string;
  documents: number;
  expectedIssues: number;
  matchedIssues: number;
  recall: number;
  violation: {
    total: number;
    truePositive: number;
    falsePositive: number;
    precision: number | null;
  };
  findings: { total: number };
  correctPatternNoise: unknown[];
  bySc?: Record<string, Ratio>;
}

export type BenchmarkFile = BenchmarkResult & { repo?: RepoBenchmark; pdf?: PdfBenchmark };

export interface HistoryEntry {
  /** File name without extension, e.g. "wave3" or "s01-axe-baseline". */
  name: string;
  result: BenchmarkFile;
}

/** Human label for a saved benchmark file name. */
export function historyLabel(name: string): string {
  const wave = /^wave(\d+)$/.exec(name);
  if (wave) return `Wave ${wave[1]}`;
  if (name === 's01-axe-baseline') return 'S01 baseline (axe-core only)';
  return name;
}

/** The files that make up the progression table: the S01 baseline and each wave's result. */
export const isHistoryFile = (name: string) =>
  name === 's01-axe-baseline' || /^wave\d+$/.test(name);

/**
 * Every benchmark file we quote, relative to `bench-results/`. `latest` is required; the rest are
 * optional and simply missing from the data when absent.
 */
export const BENCH_FILES = {
  /** Seeded fixtures, deterministic engines, no AI (`bench:run`). */
  latest: 'latest.json',
  /** The seeded run axe-core only was compared with (`bench:run -- --label=final`). */
  final: 'final.json',
  /** axe-core alone on the same pages as `final`. */
  axeOnly: 'axe-only/final-axe-only.json',
  /** The first scan: axe-core alone, before any engine (S01). */
  baseline: 's01-axe-baseline.json',
  /** The AI layer on the mock provider (`bench:run -- --ai=mock`). */
  aiMock: 'ai-mock/latest.json',
  /** The external baseline (`bench:run -- --suite=external`). */
  external: 'external/latest.json',
  /** The external baseline, axe-core layer only. */
  externalAxeOnly: 'external/axe-only.json',
} as const;

export type BenchFileKey = keyof typeof BENCH_FILES;

/** The parsed files, as `readBenchFiles` returns them. */
export interface BenchFiles {
  latest: BenchmarkFile;
  final?: BenchmarkFile;
  axeOnly?: BenchmarkFile;
  baseline?: BenchmarkFile;
  aiMock?: BenchmarkFile;
  external?: ExternalBenchmarkResult;
  externalAxeOnly?: ExternalBenchmarkResult;
  /** `s01-axe-baseline.json` and `wave*.json`, in file-name order. */
  history: HistoryEntry[];
}

// ---------------------------------------------------------------------------------------------
// Validation: only the fields something quotes. Other fields pass through untouched.

const count = z.number().int().nonnegative();
const fraction = z.number().min(0).max(1);
const RatioSchema = z.looseObject({ expected: count, matched: count, recall: fraction });
const ViolationSchema = z.looseObject({
  total: count,
  truePositive: count,
  falsePositive: count,
  precision: fraction.nullable(),
});
const ResultSchema = z.looseObject({
  generatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T/, 'must be an ISO date-time'),
  pages: count,
  correctPatternPages: count,
  expectedIssues: count,
  matchedIssues: count,
  recall: fraction,
  violation: ViolationSchema,
  findings: z.looseObject({ total: count }),
  bySc: z.record(z.string(), RatioSchema),
  byLayer: z.record(z.string(), RatioSchema),
  correctPatternNoise: z.array(z.unknown()),
  correctPatternPagesWithNoise: count.optional(),
});
const SeededSchema = ResultSchema.extend({
  repo: z
    .looseObject({
      repos: count,
      files: count,
      stories: count.optional(),
      expectedIssues: count,
      matchedIssues: count,
      recall: fraction,
      violation: ViolationSchema,
      findings: z.looseObject({ total: count }),
      correctFileNoise: z.array(z.unknown()).optional(),
      correctPatternNoise: z.array(z.unknown()).optional(),
    })
    .optional(),
  pdf: z
    .looseObject({
      skipped: z.string().optional(),
      documents: count,
      expectedIssues: count,
      matchedIssues: count,
      recall: fraction,
      violation: ViolationSchema,
      findings: z.looseObject({ total: count }),
      correctPatternNoise: z.array(z.unknown()),
    })
    .optional(),
});
const ExternalSchema = z.looseObject({
  suite: z.literal('external'),
  generatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T/, 'must be an ISO date-time'),
  overall: ResultSchema,
  sources: z.array(
    z.looseObject({
      source: z.looseObject({ id: z.string(), name: z.string(), url: z.string() }),
      excluded: count,
      result: ResultSchema,
    }),
  ),
});

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const issues = (e: z.ZodError) =>
  e.issues.map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`).join('; ');

/** Validates a seeded result file (latest.json and friends). */
export function parseBenchmarkFile(json: unknown): Parsed<BenchmarkFile> {
  const r = SeededSchema.safeParse(json);
  // The schema checks the fields we quote and passes the rest through, so the cast is sound for
  // every field read here and in bench.ts; the files are written by bench:run from these types.
  return r.success
    ? { ok: true, value: r.data as unknown as BenchmarkFile }
    : { ok: false, error: issues(r.error) };
}

/** Validates an external result file (external/latest.json, external/axe-only.json). */
export function parseExternalFile(json: unknown): Parsed<ExternalBenchmarkResult> {
  const r = ExternalSchema.safeParse(json);
  // Same reasoning as parseBenchmarkFile.
  return r.success
    ? { ok: true, value: r.data as unknown as ExternalBenchmarkResult }
    : { ok: false, error: issues(r.error) };
}

// ---------------------------------------------------------------------------------------------
// The derived data: `apps/docs/src/data/bench.json`.

/** A ratio with its display text, so every page and the README format it the same way. */
export interface BenchRatio {
  matched: number;
  total: number;
  /** 0..1, or null when there is nothing to divide by (no `violation` findings). */
  value: number | null;
  /** "88.2%", "100%", or "n/a". */
  display: string;
  /** "88.2% (179/203)", or "n/a". */
  ratio: string;
}

export interface BenchLayer {
  layer: string;
  name: string;
  matched: number;
  expected: number;
}

/** One benchmark run, ready to quote. */
export interface BenchRun {
  /** Plain-language name of the run, with its issue count. */
  label: string;
  /** Where the numbers come from: a path from the repo root, and the field inside it if any. */
  source: { file: string; field?: string };
  generatedAt: string;
  /** "2026-12-14" (UTC). */
  runDate: string;
  /** "14 December 2026" (UTC). */
  runDateText: string;
  /** Pages scanned (source files for the repo layer, documents for PDFs). */
  pages: number;
  expectedIssues: number;
  /** WCAG success criteria the expected issues cover (0 when the file doesn't say). */
  criteria: number;
  recall: BenchRatio;
  /** Precision of `violation` findings. */
  precision: BenchRatio;
  noise: {
    /** Findings of any tier on correct-pattern pages or files. */
    findings: number;
    /** Correct-pattern pages with at least one finding, when the run recorded it. */
    pagesWithNoise: number | null;
    /** Correct-pattern pages (0 for the repo layer, which counts files). */
    correctPages: number;
    /** "4 of 189 pages" or "1 finding". */
    display: string;
  };
  /** Recall by the layer expected to catch each issue, in engine order. */
  byLayer: BenchLayer[];
}

export interface BenchExternalSource {
  id: string;
  name: string;
  url: string;
  /** Items in the source's list that are not scored. */
  excluded: number;
  run: BenchRun;
}

export interface BenchData {
  /** Bumped when the shape changes. */
  version: 1;
  /** Every file read, from the repo root. */
  sources: string[];
  runs: {
    /** Seeded fixtures, deterministic engines, no AI: the headline number. */
    seeded: BenchRun;
    /** The seeded run axe-core only was compared with. */
    seededFinal?: BenchRun;
    /** axe-core alone on the same pages as `seededFinal`. */
    seededAxeOnly?: BenchRun;
    /** The first scan, axe-core alone. */
    seededAxeBaseline?: BenchRun;
    /** The AI layer on the mock provider (measures the plumbing, not model quality). */
    seededAiMock?: BenchRun;
    repo?: BenchRun;
    pdf?: BenchRun;
    external?: BenchRun;
    externalAxeOnly?: BenchRun;
  };
  /** The external baseline by source, in the order the run lists them. */
  externalSources: BenchExternalSource[];
  /** Layers the latest run did not measure, with the reason (for example the PDF layer without veraPDF). */
  notMeasured: Record<string, string>;
}

/** "88.2%", with whole numbers for 0 and 1 ("100%", "0%"). */
export function percent(value: number): string {
  if (value === 1) return '100%';
  if (value === 0) return '0%';
  return `${(value * 100).toFixed(1)}%`;
}

/** A ratio as stored by bench:run (value rounded to 3 places), or n/a when `value` is null. */
export function benchRatio(matched: number, total: number, value: number | null): BenchRatio {
  if (value === null) return { matched, total, value: null, display: 'n/a', ratio: 'n/a' };
  const display = percent(value);
  return { matched, total, value, display, ratio: `${display} (${matched}/${total})` };
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "14 December 2026" for an ISO date-time, in UTC, independent of the machine's locale. */
export function runDateText(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function noise(findings: number, pagesWithNoise: number | undefined, correctPages: number) {
  return {
    findings,
    pagesWithNoise: pagesWithNoise ?? null,
    correctPages,
    display:
      pagesWithNoise === undefined
        ? plural(findings, 'finding')
        : `${pagesWithNoise} of ${correctPages} pages`,
  };
}

function layers(byLayer: Record<string, Ratio> | undefined): BenchLayer[] {
  return Object.entries(byLayer ?? {})
    .sort(([a], [b]) => layerRank(a) - layerRank(b) || a.localeCompare(b))
    .map(([layer, r]) => ({
      layer,
      name: layerName(layer),
      matched: r.matched,
      expected: r.expected,
    }));
}

const dates = (generatedAt: string) => ({
  generatedAt,
  runDate: generatedAt.slice(0, 10),
  runDateText: runDateText(generatedAt),
});

/** A run from a seeded or external result object. */
export function runFrom(
  result: BenchmarkResult,
  label: string,
  source: BenchRun['source'],
): BenchRun {
  return {
    label,
    source,
    ...dates(result.generatedAt),
    pages: result.pages,
    expectedIssues: result.expectedIssues,
    criteria: Object.keys(result.bySc).length,
    recall: benchRatio(result.matchedIssues, result.expectedIssues, result.recall),
    precision: benchRatio(
      result.violation.truePositive,
      result.violation.total,
      result.violation.precision,
    ),
    noise: noise(
      result.correctPatternNoise.length,
      result.correctPatternPagesWithNoise,
      result.correctPatternPages,
    ),
    byLayer: layers(result.byLayer),
  };
}

const path = (key: BenchFileKey) => `bench-results/${BENCH_FILES[key]}`;

/** Derives the quotable numbers from the parsed files. Deterministic for a given input. */
export function buildBenchData(files: BenchFiles): BenchData {
  const { latest } = files;
  const sources = new Set<string>([path('latest')]);
  const notMeasured: Record<string, string> = {};
  const runs: BenchData['runs'] = {
    seeded: runFrom(
      latest,
      `Clear A11Y, deterministic engines, no AI (${plural(latest.expectedIssues, 'issue')} across ${plural(Object.keys(latest.bySc).length, 'WCAG criterion', 'WCAG criteria')})`,
      { file: path('latest') },
    ),
  };

  const sameIssues =
    files.final !== undefined &&
    files.axeOnly !== undefined &&
    files.final.expectedIssues === files.axeOnly.expectedIssues;
  if (files.axeOnly) {
    sources.add(path('axeOnly'));
    runs.seededAxeOnly = runFrom(
      files.axeOnly,
      `axe-core only (${plural(files.axeOnly.expectedIssues, 'issue')})`,
      { file: path('axeOnly') },
    );
  }
  if (files.final) {
    sources.add(path('final'));
    runs.seededFinal = runFrom(
      files.final,
      `Clear A11Y, deterministic engines, no AI (${sameIssues ? 'the same ' : ''}${plural(files.final.expectedIssues, 'issue')})`,
      { file: path('final') },
    );
  }
  if (files.baseline) {
    sources.add(path('baseline'));
    runs.seededAxeBaseline = runFrom(
      files.baseline,
      `axe-core only (first scan, ${plural(files.baseline.expectedIssues, 'issue')})`,
      { file: path('baseline') },
    );
  }
  if (files.aiMock) {
    sources.add(path('aiMock'));
    runs.seededAiMock = runFrom(
      files.aiMock,
      `Clear A11Y with the AI layer on the mock provider (recorded answers: measures the plumbing, not model quality; ${plural(files.aiMock.expectedIssues, 'issue')})`,
      { file: path('aiMock') },
    );
  }

  const repo = latest.repo;
  if (repo) {
    runs.repo = {
      label: `Repo layer (${plural(repo.repos, 'sample repo')}, ${plural(repo.files, 'source file')}${repo.stories ? `, ${plural(repo.stories, 'Storybook story', 'Storybook stories')}` : ''})`,
      source: { file: path('latest'), field: 'repo' },
      ...dates(latest.generatedAt),
      pages: repo.files,
      expectedIssues: repo.expectedIssues,
      criteria: Object.keys(repo.bySc ?? {}).length,
      recall: benchRatio(repo.matchedIssues, repo.expectedIssues, repo.recall),
      precision: benchRatio(
        repo.violation.truePositive,
        repo.violation.total,
        repo.violation.precision,
      ),
      noise: noise((repo.correctFileNoise ?? repo.correctPatternNoise ?? []).length, undefined, 0),
      byLayer: layers(repo.byLayer),
    };
  }

  const pdf = latest.pdf;
  if (pdf?.skipped) notMeasured['pdf'] = pdf.skipped;
  else if (pdf) {
    runs.pdf = {
      label: `PDF layer (veraPDF, ${plural(pdf.documents, 'fixture PDF')})`,
      source: { file: path('latest'), field: 'pdf' },
      ...dates(latest.generatedAt),
      pages: pdf.documents,
      expectedIssues: pdf.expectedIssues,
      criteria: Object.keys(pdf.bySc ?? {}).length,
      recall: benchRatio(pdf.matchedIssues, pdf.expectedIssues, pdf.recall),
      precision: benchRatio(
        pdf.violation.truePositive,
        pdf.violation.total,
        pdf.violation.precision,
      ),
      noise: noise(pdf.correctPatternNoise.length, undefined, 0),
      byLayer: [],
    };
  }

  const externalSources: BenchExternalSource[] = [];
  const ext = files.external;
  if (ext) {
    sources.add(path('external'));
    runs.external = runFrom(
      { ...ext.overall, generatedAt: ext.generatedAt },
      `External baseline: pages and issue lists we did not write (${plural(ext.sources.length, 'outside source')}, ${plural(ext.overall.expectedIssues, 'issue')}), no AI`,
      { file: path('external'), field: 'overall' },
    );
    ext.sources.forEach((s, i) =>
      externalSources.push({
        id: s.source.id,
        name: s.source.name,
        url: s.source.url,
        excluded: s.excluded,
        run: runFrom({ ...s.result, generatedAt: ext.generatedAt }, s.source.name, {
          file: path('external'),
          field: `sources.${i}`,
        }),
      }),
    );
  }
  if (files.externalAxeOnly) {
    const x = files.externalAxeOnly;
    sources.add(path('externalAxeOnly'));
    runs.externalAxeOnly = runFrom(
      { ...x.overall, generatedAt: x.generatedAt },
      // The source count is stated because this run is refreshed by hand, less often than the
      // full external run, so the two rows can cover different sources.
      `External baseline, axe-core layer only (${plural(x.sources.length, 'outside source')}, ${plural(x.overall.expectedIssues, 'issue')})`,
      { file: path('externalAxeOnly'), field: 'overall' },
    );
  }

  return { version: 1, sources: [...sources].sort(), runs, externalSources, notMeasured };
}

// ---------------------------------------------------------------------------------------------
// The README block, rendered from the same data.

export const README_BENCH_START = '<!-- BENCH:START -->';
export const README_BENCH_END = '<!-- BENCH:END -->';

/** The precision the project holds `violation` findings to (AGENTS.md, "Definition of coverage"). */
export const VIOLATION_PRECISION_TARGET = 0.95;

/**
 * Text made safe for one GitHub Markdown table cell. Backslashes are escaped first, so a `\`
 * already in the text can't swallow the escape we add before a `|`; line breaks become spaces.
 */
export const markdownTableCell = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n|\r|\n/g, ' ');
const precisionCell = (r: BenchRatio) =>
  r.value === null ? 'n/a (no `violation` findings)' : r.ratio;

/** The order of the README table rows. */
const README_ROWS: Array<keyof BenchData['runs']> = [
  'seededAxeOnly',
  'seededFinal',
  'seededAxeBaseline',
  'seeded',
  'seededAiMock',
  'repo',
  'pdf',
  'external',
  'externalAxeOnly',
];

/** "A", "A and B", "A, B and C". */
const listNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * The README's sentence on `violation` precision by external source. A source with no `violation`
 * findings has nothing to measure, so it is named apart instead of being counted as meeting the
 * target.
 */
function externalPrecisionText(sources: BenchExternalSource[]): string {
  const measured = sources.filter((s) => s.run.precision.value !== null);
  const none = sources.filter((s) => s.run.precision.value === null);
  const below = measured.filter(
    (s) => (s.run.precision.value ?? 1) < VIOLATION_PRECISION_TARGET,
  );
  const target = `our ${VIOLATION_PRECISION_TARGET} target`;
  let text: string;
  if (measured.length === 0) text = 'No source has `violation` findings.';
  else if (below.length > 0)
    text = `Precision of \`violation\` is below ${target} on ${below.map((s) => `${s.name}: ${s.run.precision.ratio}`).join('; ')}.`;
  else if (none.length === 0) text = `Precision of \`violation\` meets ${target} on every source.`;
  else
    text = `Precision of \`violation\` meets ${target} on every source that has \`violation\` findings.`;
  if (measured.length > 0 && none.length > 0)
    text += ` ${listNames(none.map((s) => s.name))} ${none.length === 1 ? 'has' : 'have'} none.`;
  return text;
}

/**
 * The Markdown between the README's BENCH markers. Every number comes from `data`; the prose around
 * them is fixed. Run it through Prettier before comparing with the README (bench-files.ts does).
 */
export function renderReadmeBench(data: BenchData): string {
  const out: string[] = [
    '<!-- Written by `pnpm nx run docs:readme-bench` from bench-results/. Do not edit by hand. -->',
  ];
  const rows = README_ROWS.flatMap((key) => {
    const run = data.runs[key];
    if (!run) return [];
    // The external row leads with a bold name so it stands apart from the seeded rows.
    const label =
      key === 'external'
        ? run.label.replace(/^External baseline:/, '**External baseline:**')
        : run.label;
    return [{ label, run }];
  });
  out.push(
    [
      '| | Recall (any tier) | Precision of `violation` | Noise on correct pages | Run |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(
        ({ label, run: r }) =>
          `| ${markdownTableCell(label)} | ${r.recall.ratio} | ${precisionCell(r.precision)} | ${r.noise.display} | ${r.runDate} |`,
      ),
    ].join('\n'),
  );
  if (data.notMeasured['pdf'])
    out.push(
      `The PDF layer was not measured in the latest run: ${data.notMeasured['pdf'].replace(/\.$/, '')}.`,
    );

  const seeded = data.runs.seeded;
  out.push(
    `By layer (seeded fixtures, ${seeded.runDateText} run): ${seeded.byLayer
      .map((l) => `${l.name} ${l.matched}/${l.expected}`)
      .join(
        ', ',
      )}. The AI and persona layers run with no model configured here, so issues that need judgment count as missed; the mock-provider row runs the AI layer on recorded answers.`,
  );

  const ext = data.runs.external;
  if (ext) {
    out.push(
      [
        `**External baseline.** ${data.externalSources.length === 1 ? 'One outside source is' : `${data.externalSources.length} outside sources are`} vendored in \`fixtures/external/\` and scored against each source's own published list of what is wrong, offline, with no AI and no engine tuned to them.`,
        `By source (${ext.runDateText} run): ${data.externalSources.map((s) => `${s.name} ${s.run.recall.ratio}`).join(', ')}.`,
        externalPrecisionText(data.externalSources),
        "Caveats: the sources don't name elements, so a finding with the right criterion on the right page counts; these are test and demonstration pages, not a real audit.",
        'The misses, ranked, are in [docs/benchmark-external.md](docs/benchmark-external.md); the method is [ADR 0024](docs/adr/0024-external-benchmark.md). To score against your own sanitized audit, use `clear-a11y bench import-audit` ([guide](docs/audit-import.md)).',
      ].join(' '),
    );
  }

  out.push(`Source: ${data.sources.map((s) => `[\`${s}\`](${s})`).join(', ')}.`);
  return out.join('\n\n');
}

/** Replaces what is between the README's BENCH markers. Throws when the markers are missing. */
export function replaceReadmeBench(readme: string, block: string): string {
  const start = readme.indexOf(README_BENCH_START);
  const end = readme.indexOf(README_BENCH_END);
  if (start < 0 || end < 0 || end < start)
    throw new Error(`README.md needs ${README_BENCH_START} followed by ${README_BENCH_END}.`);
  return `${readme.slice(0, start + README_BENCH_START.length)}\n\n${block}\n\n${readme.slice(end)}`;
}
