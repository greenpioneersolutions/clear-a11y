import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  parseAllowlist,
  startStaticServer,
  type BlockedRequest,
  type EgressOptions,
} from '@clear-a11y/browser';
import {
  ExternalSuiteSchema,
  type ClearA11yConfigInput,
  type ExpectedPage,
  type ExternalSource,
  type ExternalSuite,
  type Finding,
} from '@clear-a11y/core';
import { createScanner, type ScannerOptions } from '../scan.js';
import type { PageConsistencyView } from '../consistency.js';
import { pagePathOf } from './match.js';
import { applyConsistencyPass } from './page-sets.js';
import { createGapTally } from './gaps.js';
import { collectFindings } from './run.js';
import { scoreBenchmark } from './score.js';
import {
  addSettledTargetSizes,
  settledTargetSizes,
  targetSizeFindings,
  type SettledTargetSize,
} from './target-size-settled.js';
import type { BenchmarkGaps, BenchmarkResult } from './types.js';

/** Loads and validates fixtures/expected/external/<id>.json, optionally only some sources. */
export async function loadExternalSuites(
  dir: string,
  only?: readonly string[],
): Promise<ExternalSuite[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  const suites = await Promise.all(
    files.map(async (file) => {
      const parsed = ExternalSuiteSchema.safeParse(
        JSON.parse(await readFile(join(dir, file), 'utf-8')),
      );
      if (!parsed.success) throw new Error(`${file}: ${parsed.error.message}`);
      if (`${parsed.data.source.id}.json` !== file)
        throw new Error(`${file}: source id "${parsed.data.source.id}" must match the file name`);
      return parsed.data;
    }),
  );
  if (only?.length) {
    const unknown = only.filter((id) => !suites.some((s) => s.source.id === id));
    if (unknown.length)
      throw new Error(
        `unknown external source(s): ${unknown.join(', ')} (have: ${suites.map((s) => s.source.id).join(', ')})`,
      );
    return suites.filter((s) => only.includes(s.source.id));
  }
  return suites;
}

/**
 * External sources whose page folders are pages of one site (W3C BAD: the four "before" pages share
 * one site, and so do the four "after" pages). The consistency checks (3.2.3, 3.2.4, 3.2.6) and the
 * 2.4.5 Multiple Ways check compare the pages of each folder. Other sources' folders hold unrelated test pages (ACT test cases,
 * GOV.UK example pages), which are not a site.
 */
export const SITE_SOURCES: ReadonlySet<string> = new Set(['w3c-bad']);

export interface ExternalSourceResult {
  source: ExternalSource;
  /** Items in the source's list that are not scored (AAA, advisory, no claim), with reasons in the suite file. */
  excluded: number;
  result: BenchmarkResult;
}

export interface ExternalBenchmarkResult {
  suite: 'external';
  generatedAt: string;
  label?: string;
  /** All sources together; page paths are prefixed with `<source id>/`. */
  overall: BenchmarkResult;
  sources: ExternalSourceResult[];
  /**
   * Reporting only (#562), with `collectTargetSize`: what the target-size disagreement list
   * reads. Not scored, and not part of `latest.json` (the bench writes it to its own files).
   */
  targetSize?: ExternalTargetSizeInputs;
}

/**
 * The inputs of the external target-size disagreement list (#562), keyed by `<source id>/<page>`:
 * the findings of `static/target-size` and `visual/target-size` as scored, and the axe-core
 * target-size findings an engine-visual pass settled (ADR 0034), which scoring never sees.
 */
export interface ExternalTargetSizeInputs {
  findingsByPage: Map<string, Finding[]>;
  settledByPage: Map<string, SettledTargetSize[]>;
}

const prefixed = (id: string, page: ExpectedPage): ExpectedPage => ({
  ...page,
  page: `${id}/${page.page}`,
});

/**
 * Every scored page of the suites, with its path prefixed `<source id>/` as in the overall result.
 * Pure. The target-size disagreement list (#562) reads it to say what a source lists for a target.
 */
export function externalExpectedPages(suites: readonly ExternalSuite[]): ExpectedPage[] {
  return suites.flatMap((s) => s.pages.map((p) => prefixed(s.source.id, p)));
}

/**
 * Scores external suites. `findingsBySource` maps a source id to its findings keyed by page path
 * (relative to that source's site). Each source is scored on its own and all together.
 */
export function scoreExternalBenchmark(
  suites: readonly ExternalSuite[],
  findingsBySource: ReadonlyMap<string, ReadonlyMap<string, readonly Finding[]>>,
  options: { label?: string; now?: Date; filter?: string } = {},
): ExternalBenchmarkResult {
  const now = options.now ?? new Date();
  const keep = (id: string, p: ExpectedPage) =>
    !options.filter || `${id}/${p.page}`.startsWith(options.filter);
  const sources = suites
    .filter((suite) => suite.pages.some((p) => keep(suite.source.id, p)))
    .map((suite) => {
      const id = suite.source.id;
      const findings = findingsBySource.get(id) ?? new Map<string, readonly Finding[]>();
      return {
        source: suite.source,
        excluded: suite.excluded.length,
        result: scoreBenchmark(
          suite.pages.filter((p) => keep(id, p)).map((p) => prefixed(id, p)),
          new Map([...findings].map(([page, f]) => [`${id}/${page}`, f])),
          { now },
        ),
      };
    });
  const allPages = suites.flatMap((s) =>
    s.pages.filter((p) => keep(s.source.id, p)).map((p) => prefixed(s.source.id, p)),
  );
  const allFindings = new Map<string, readonly Finding[]>();
  for (const [id, byPage] of findingsBySource)
    for (const [page, f] of byPage) allFindings.set(`${id}/${page}`, f);
  return {
    suite: 'external',
    generatedAt: now.toISOString(),
    ...(options.label ? { label: options.label } : {}),
    overall: scoreBenchmark(allPages, allFindings, { now, label: options.label }),
    sources,
  };
}

/**
 * Egress policy that keeps a scan on the local fixture server: its origin is allowlisted and every
 * host name is refused without a DNS lookup, so third-party embeds in vendored pages (videos,
 * frames, scripts) never load and results don't depend on the network.
 */
export function offlineEgress(
  origin: string,
  onBlock?: (blocked: BlockedRequest) => void,
): EgressOptions {
  return {
    allowlist: parseAllowlist(origin),
    ...(onBlock ? { onBlock } : {}),
    lookup: async (host) => {
      throw new Error(`offline benchmark: ${host} is not reachable`);
    },
  };
}

export interface ExternalBenchmarkOptions extends Omit<ScannerOptions, 'config' | 'egress'> {
  /** fixtures/external: one folder per source with its site directory. */
  externalDir: string;
  /** fixtures/expected/external: one suite file per source. */
  expectedDir: string;
  /** Only these source ids. */
  sources?: readonly string[];
  /** Only pages whose `<source id>/<page>` path starts with this prefix. */
  filter?: string;
  config?: ClearA11yConfigInput;
  label?: string;
  concurrency?: number;
  onPage?: (page: string, findings: number) => void;
  /** Every request the offline guard refused (a third-party embed, script or frame). */
  onBlockedRequest?: (blocked: BlockedRequest) => void;
  /**
   * Also return `targetSize`, the inputs of the target-size disagreement list (#562). Reporting
   * only: scores, matching and every other field of the result are the same either way.
   */
  collectTargetSize?: boolean;
}

/** Serves each vendored source on 127.0.0.1 with no network access, scans it and scores it. */
export async function runExternalBenchmark(
  options: ExternalBenchmarkOptions,
): Promise<ExternalBenchmarkResult> {
  const suites = await loadExternalSuites(options.expectedDir, options.sources);
  const findingsBySource = new Map<string, Map<string, Finding[]>>();
  const sourceOfBase = new Map<string, string>();
  const overallTally = createGapTally({
    pageOf: (u) => {
      for (const [base, id] of sourceOfBase)
        if (u.startsWith(base)) return `${id}/${u.slice(base.length)}`;
      return u;
    },
  });
  const sourceGaps = new Map<string, BenchmarkGaps>();
  // axe-core target-size findings engine-visual measured and passed (reporting only, #562).
  const settledByPage = new Map<string, SettledTargetSize[]>();
  for (const suite of suites) {
    const id = suite.source.id;
    const pages = suite.pages.filter(
      (p) => !options.filter || `${id}/${p.page}`.startsWith(options.filter),
    );
    if (!pages.length) continue;
    const server = await startStaticServer({
      root: join(options.externalDir, id, suite.source.siteDir),
    });
    const scanner = await createScanner({
      ...options,
      egress: offlineEgress(server.origin, options.onBlockedRequest),
      config: {
        ...options.config,
        output: { screenshots: false, ...options.config?.output },
      },
    });
    const base = server.url('/');
    sourceOfBase.set(base, id);
    const tally = createGapTally({
      pageOf: (u) => (u.startsWith(base) ? u.slice(base.length) : u),
    });
    // Links, buttons and navigations per page, for the consistency checks on a site source.
    const consistency = new Map<string, PageConsistencyView[]>();
    const isSite = SITE_SOURCES.has(id);
    try {
      const byPage = await collectFindings({
        expected: pages,
        baseUrl: base,
        concurrency: options.concurrency,
        scan: async (url) => {
          const scan = await scanner.scanUrl(url);
          tally.add(scan);
          overallTally.add(scan);
          if (options.collectTargetSize)
            addSettledTargetSizes(
              settledByPage,
              settledTargetSizes(scan.resolved ?? [], (u) => `${id}/${pagePathOf(u, base)}`),
            );
          if (isSite && scan.consistencyViews?.length)
            consistency.set(pagePathOf(url, base), scan.consistencyViews);
          return scan.findings;
        },
        onPage: (page, findings) => options.onPage?.(`${id}/${page}`, findings.length),
      });
      findingsBySource.set(
        id,
        isSite ? applyConsistencyPass(byPage, pages, consistency, base) : byPage,
      );
      sourceGaps.set(id, tally.summary());
    } finally {
      await scanner.close();
      await server.close();
    }
  }
  const scored = scoreExternalBenchmark(suites, findingsBySource, {
    label: options.label,
    filter: options.filter,
  });
  return {
    ...scored,
    overall: { ...scored.overall, gaps: overallTally.summary() },
    sources: scored.sources.map((s) => {
      const gaps = sourceGaps.get(s.source.id);
      return gaps ? { ...s, result: { ...s.result, gaps } } : s;
    }),
    ...(options.collectTargetSize
      ? {
          targetSize: {
            findingsByPage: externalTargetSizeFindings(findingsBySource),
            settledByPage,
          },
        }
      : {}),
  };
}

/**
 * Pure: the findings of the two target-size rules of every source, keyed by `<source id>/<page>`
 * like the overall result. Every scanned page keeps its key, with an empty list when it has none.
 */
export function externalTargetSizeFindings(
  findingsBySource: ReadonlyMap<string, ReadonlyMap<string, readonly Finding[]>>,
): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>();
  for (const [id, byPage] of findingsBySource)
    for (const [page, findings] of targetSizeFindings(byPage)) out.set(`${id}/${page}`, findings);
  return out;
}
