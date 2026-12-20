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
   */
  suite: 'seeded' | 'external';
  /** External suite only: these source ids (alphagov, w3c-bad, act-rules). */
  sources?: string[];
}

/**
 * Parses `--label=x --out=dir --filter=keyboard/ --concurrency=2 --ai=mock --suite=external
 * --sources=alphagov,act-rules` (also accepts `--flag value`).
 */
export function parseArgs(argv: readonly string[]): BenchArgs {
  const get = (name: string): string | undefined => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i < 0) return undefined;
    const arg = argv[i] as string;
    return arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
  };
  const label = get('label');
  if (label !== undefined && !/^[a-z0-9][a-z0-9._-]*$/i.test(label)) {
    throw new Error(`--label must be a simple name (letters, digits, . _ -), got "${label}"`);
  }
  const ai = get('ai');
  if (ai !== undefined && ai !== 'mock') {
    throw new Error(`--ai only accepts "mock" (synthetic recorded responses), got "${ai}"`);
  }
  const suite = get('suite') ?? 'seeded';
  if (suite !== 'seeded' && suite !== 'external') {
    throw new Error(`--suite must be "seeded" or "external", got "${suite}"`);
  }
  const sources = get('sources')?.split(',').filter(Boolean);
  if (sources && suite !== 'external') throw new Error('--sources needs --suite=external');
  if (suite === 'external' && ai !== undefined) {
    throw new Error(
      '--ai=mock has recordings for the seeded pages only; use it without --suite=external',
    );
  }
  return {
    suite,
    ...(sources?.length ? { sources } : {}),
    ...(label ? { label } : {}),
    ...(ai ? { ai } : {}),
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
