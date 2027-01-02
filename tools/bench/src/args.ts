import {
  CRITERION_SUITES,
  SUITE_TOOLS,
  isCriterionSuite,
  isSuiteTool,
  type CriterionSuiteId,
  type SuiteToolId,
} from './suites/tools.js';

export interface BenchArgs {
  label?: string;
  out: string;
  filter?: string;
  concurrency: number;
  /** Only these engine keys, e.g. ["static"] for the axe-only baseline. */
  engines?: string[];
  /**
   * `mock`: add the AI layer with the mock provider answering from the synthetic recordings in
   * packages/test-utils/recordings/ai. Measures the plumbing (selection, mapping, hardening),
   * not model quality. Default: no AI, like a fresh install.
   */
  ai?: 'mock';
  /**
   * `seeded` (default): fixtures/site, the pages written alongside the engines.
   * `external`: fixtures/external, test material we did not write, scored separately (ADR 0024).
   * `non-text-contrast`: a criterion suite (fixtures/suites/<id>.json): its pages scanned by each
   * tool in `tools` and scored on its one criterion, to <out>/<id>/ (#194).
   */
  suite: 'seeded' | 'external' | CriterionSuiteId;
  /** Criterion suites only: the tools to run head to head (default: all of `SUITE_TOOLS`). */
  tools?: SuiteToolId[];
  /** Criterion suites only: the IBM Equal Access engine file (`ace.js`) for its adapter. */
  ibmEngine?: string;
  /**
   * External suite only: these source ids (alphagov, w3c-bad, act-rules, govuk-patterns, pace).
   * `pace` is reported separately, in external/pace/ (SEPARATE_SOURCES in external-sources.ts).
   */
  sources?: string[];
  /**
   * Seeded suite only: scan one share of the pages (`--shard=2/3`) and write a shard file instead
   * of results. `bench:merge` scores the shard files together.
   */
  shard?: { index: number; total: number };
  /**
   * Seeded suite only, for timing (#504): `--color-schemes=light,dark` scans every page with the
   * dark colour-scheme pass too (`colorSchemes` in the config). Its dark-only barrier page is not
   * scored (no per-page config), so compare the printed scan time with a default run; write the
   * results elsewhere with `--out`, because the default benchmark is light only.
   */
  colorSchemes?: ('light' | 'dark')[];
}

/** Arguments of `bench:merge`. */
export interface MergeArgs {
  /** Directory holding the shard files (searched recursively). */
  from: string;
  out: string;
  label?: string;
}

/** Arguments of `bench:compare`. */
export interface CompareArgs {
  /** The result to compare against (for example main's): a `latest.json` or the folder holding it. */
  base: string;
  /** The result being checked (for example a branch's): a `latest.json` or the folder holding it. */
  head: string;
  /** Names shown in the markdown. */
  baseLabel: string;
  headLabel: string;
  /** Write the markdown here instead of to standard output. */
  out?: string;
}

/** `name=value` or `name value` from argv. */
const getter =
  (argv: readonly string[]) =>
  (name: string): string | undefined => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i < 0) return undefined;
    const arg = argv[i] as string;
    return arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
  };

function checkLabel(label: string | undefined): void {
  if (label !== undefined && !/^[a-z0-9][a-z0-9._-]*$/i.test(label)) {
    throw new Error(`--label must be a simple name (letters, digits, . _ -), got "${label}"`);
  }
}

/** `2/3` -> { index: 2, total: 3 }. */
export function parseShard(value: string): { index: number; total: number } {
  const parts = value.split('/');
  const [index, total] = parts.map((p) => (/^[0-9]{1,4}$/.test(p) ? Number(p) : NaN));
  if (
    parts.length !== 2 ||
    !Number.isInteger(index) ||
    !Number.isInteger(total) ||
    (index as number) < 1 ||
    (index as number) > (total as number)
  ) {
    throw new Error(
      `--shard must be <index>/<total> with 1 <= index <= total (e.g. 1/3), got "${value}"`,
    );
  }
  return { index: index as number, total: total as number };
}

/**
 * Parses `--label=x --out=dir --filter=keyboard/ --concurrency=2 --ai=mock --suite=external
 * --sources=alphagov,act-rules --shard=1/3 --color-schemes=light,dark --tools=clear-a11y,axe-core
 * --ibm-engine=<ace.js>` (also accepts `--flag value`).
 */
export function parseArgs(argv: readonly string[]): BenchArgs {
  const get = getter(argv);
  const label = get('label');
  checkLabel(label);
  const ai = get('ai');
  if (ai !== undefined && ai !== 'mock') {
    throw new Error(`--ai only accepts "mock" (synthetic recorded responses), got "${ai}"`);
  }
  const suite = get('suite') ?? 'seeded';
  if (suite !== 'seeded' && suite !== 'external' && !isCriterionSuite(suite)) {
    throw new Error(
      `--suite must be "seeded", "external" or a criterion suite (${CRITERION_SUITES.join(', ')}), got "${suite}"`,
    );
  }
  const criterion = isCriterionSuite(suite);
  const tools = get('tools')?.split(',').filter(Boolean);
  const ibmEngine = get('ibm-engine');
  if ((tools || ibmEngine) && !criterion) {
    throw new Error(
      `--tools and --ibm-engine need a criterion suite (${CRITERION_SUITES.join(', ')})`,
    );
  }
  const unknownTool = tools?.find((t) => !isSuiteTool(t));
  if (unknownTool) {
    throw new Error(`--tools accepts ${SUITE_TOOLS.join(', ')}, got "${unknownTool}"`);
  }
  if (criterion && get('engines')) {
    throw new Error('a criterion suite picks what runs with --tools, not --engines');
  }
  if (criterion && ai !== undefined) {
    throw new Error('--ai=mock has recordings for the seeded suite only');
  }
  const sources = get('sources')?.split(',').filter(Boolean);
  if (sources && suite !== 'external') throw new Error('--sources needs --suite=external');
  if (suite === 'external' && ai !== undefined) {
    throw new Error(
      '--ai=mock has recordings for the seeded pages only; use it without --suite=external',
    );
  }
  const schemesArg = get('color-schemes');
  const colorSchemes = schemesArg?.split(',').filter(Boolean);
  if (colorSchemes) {
    if (!colorSchemes.includes('light') || colorSchemes.some((c) => c !== 'light' && c !== 'dark'))
      throw new Error(`--color-schemes must be light or light,dark, got "${schemesArg}"`);
    if (suite !== 'seeded') throw new Error('--color-schemes is for the seeded suite only');
    if (get('out') === undefined)
      throw new Error('--color-schemes needs --out: the default benchmark results are light only');
  }
  const shardArg = get('shard');
  const shard = shardArg === undefined ? undefined : parseShard(shardArg);
  if (shard && suite !== 'seeded') throw new Error('--shard is for the seeded suite only');
  if (shard && colorSchemes) throw new Error('--color-schemes is not for sharded runs');
  if (shard && label) {
    throw new Error('--label goes on bench:merge, which writes the results of a sharded run');
  }
  return {
    suite,
    ...(tools?.length ? { tools: tools.filter(isSuiteTool) } : {}),
    ...(ibmEngine ? { ibmEngine } : {}),
    ...(shard ? { shard } : {}),
    ...(sources?.length ? { sources } : {}),
    ...(label ? { label } : {}),
    ...(ai ? { ai } : {}),
    ...(colorSchemes ? { colorSchemes: colorSchemes as ('light' | 'dark')[] } : {}),
    out: get('out') ?? 'bench-results',
    ...(get('filter') ? { filter: get('filter') } : {}),
    concurrency: Number(get('concurrency') ?? 4),
    ...(get('engines') ? { engines: (get('engines') as string).split(',').filter(Boolean) } : {}),
  };
}

/**
 * True when an external run also runs the unscored 2.4.1 diagnostic (#206): with the ACT source,
 * unless a filter points elsewhere. Its examples live in fixtures/external/act-rules.
 */
export const runsBypassDiagnostic = (args: Pick<BenchArgs, 'sources' | 'filter'>): boolean =>
  (!args.sources?.length || args.sources.includes('act-rules')) &&
  (!args.filter || args.filter.startsWith('act-rules'));

/** Parses `bench:merge` arguments: `--from=dir [--out=bench-results] [--label=x]`. */
export function parseMergeArgs(argv: readonly string[]): MergeArgs {
  const get = getter(argv);
  const from = get('from');
  if (!from) throw new Error('bench:merge needs --from=<directory with the shard files>');
  const label = get('label');
  checkLabel(label);
  return { from, out: get('out') ?? 'bench-results', ...(label ? { label } : {}) };
}

/**
 * Parses `bench:compare` arguments: `--base=<file or dir> --head=<file or dir> [--base-label=x]
 * [--head-label=y] [--out=<file>]`.
 */
export function parseCompareArgs(argv: readonly string[]): CompareArgs {
  const get = getter(argv);
  const base = get('base');
  const head = get('head');
  if (!base || !head) {
    throw new Error(
      'bench:compare needs --base=<latest.json or its folder> and --head=<latest.json or its folder>',
    );
  }
  const out = get('out');
  return {
    base,
    head,
    baseLabel: get('base-label') || 'base',
    headLabel: get('head-label') || 'head',
    ...(out ? { out } : {}),
  };
}
