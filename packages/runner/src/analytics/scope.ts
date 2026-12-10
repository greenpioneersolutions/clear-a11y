import type { CoverageScope, ScanResult } from '@clear-a11y/core';
import type { RepoRuntimeSummary } from '../repo.js';
import type { RunNarrowing } from './event.js';

/**
 * Options and scan outcomes that limit which files, stories, routes, pages or engines a scan
 * looked at. Every entry point that reports a run (the CLI, the MCP tools, the extension bridge)
 * maps its own inputs onto these fields; the CLI flag or config key each one comes from is named
 * below.
 */
export interface ScanNarrowingFlags {
  /** Only changed files were scanned (CLI `--changed`). */
  changed?: unknown;
  /** Only files changed since a git ref were scanned (CLI `--since <ref>`). */
  since?: unknown;
  /** Only the listed routes were scanned (CLI `--routes`). */
  routes?: unknown;
  /** A story cap (CLI `--max-stories`) leaves stories unchecked. */
  maxStories?: unknown;
  /** The repo scan hit the story limit (default 50) even without a story cap. */
  storiesCapped?: boolean;
  /** A crawl stopped at its page limit (CLI `--max-pages`), so linked pages were left unchecked. */
  pagesCapped?: boolean;
  /** A repo scan with no runtime layer (lint only: no Storybook stories scanned and no `--boot` pages). */
  lintOnly?: boolean;
  /** The repo scan's runtime time budget (`repo.runtimeTimeoutMs`) ran out before every story or page. */
  budgetExhausted?: boolean;
  /** The `--boot` dev-server crawl reached `crawl.maxPages`. */
  bootCrawlCapped?: boolean;
  /** The repo scan's runtime layer threw partway through. */
  runtimeFailed?: boolean;
  /** A non-empty `repo.storyFilter` chose which Storybook stories the repo scan ran. */
  storyFiltered?: boolean;
  /** The repo scan's lint layer left source files out (`repo.maxFiles`, `repo.maxFileBytes`, or Angular templates left unlinted). */
  lintTruncated?: boolean;
  /**
   * Hidden states (menus, dialogs, form errors) were not opened, so only each page's default state
   * was scanned (the MCP tools' `states: false`; the CLI has no such option).
   */
  noStates?: boolean;
  /** The config switches off an engine (or check) that runs by default (`enginesNarrowedByConfig`). */
  enginesOff?: boolean;
  /** A retest (CLI `--previous`) only re-checks what the earlier report held. */
  previous?: unknown;
  /** Running only some engines (CLI `--engines <list>`) leaves the other engines' findings unchecked. */
  engines?: readonly string[];
}

/** An empty `engines` list narrows nothing, so only a non-empty list counts as set. */
const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

const isSet = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== false && value !== '' && !isEmptyList(value);

/** How the options narrow a run: `engines` wins over `pages`; undefined when nothing narrows it. */
export function scanNarrowing(flags: ScanNarrowingFlags): RunNarrowing | undefined {
  if (isSet(flags.engines) || flags.enginesOff === true) return 'engines';
  const pages = [
    flags.changed,
    flags.since,
    flags.routes,
    flags.maxStories,
    flags.storiesCapped,
    flags.pagesCapped,
    flags.lintOnly,
    flags.budgetExhausted,
    flags.bootCrawlCapped,
    flags.runtimeFailed,
    flags.storyFiltered,
    flags.lintTruncated,
    flags.noStates,
    flags.previous,
  ].some(isSet);
  return pages ? 'pages' : undefined;
}

/**
 * Coverage of a scan run for run analytics, from whichever entry point ran it: scope `full` only
 * for a repo target with no option or cap that narrows what is scanned. Every URL scan is
 * `partial` (only the listed pages were checked), and so is every app scan (only the listed
 * screens were). `narrowed` tells the event builder how the run was narrowed, so it stays
 * `partial` whatever `analytics.scope` says and, for `engines`, sends no page hashes.
 */
export function scanScope(
  target: { kind: 'url' | 'repo' | 'app' },
  flags: ScanNarrowingFlags,
): { scope: CoverageScope; narrowed?: RunNarrowing } {
  const narrowed = scanNarrowing(flags);
  const scope: CoverageScope = target.kind === 'repo' && !narrowed ? 'full' : 'partial';
  return { scope, ...(narrowed ? { narrowed } : {}) };
}

/** The narrowing fields a repo scan's runtime summary sets (see `repoRuntimeGaps`). */
export type RepoRuntimeGaps = Required<
  Pick<
    ScanNarrowingFlags,
    | 'storiesCapped'
    | 'lintOnly'
    | 'budgetExhausted'
    | 'bootCrawlCapped'
    | 'runtimeFailed'
    | 'storyFiltered'
    | 'lintTruncated'
  >
>;

/**
 * What a repo scan's runtime layer (and its lint layer) left unchecked, read from `scanRepo`'s
 * `runtime` summary, as narrowing flags for `scanScope`.
 */
export function repoRuntimeGaps(
  runtime: Pick<
    RepoRuntimeSummary,
    | 'pages'
    | 'storiesCapped'
    | 'budgetExhausted'
    | 'bootCrawlCapped'
    | 'runtimeFailed'
    | 'storyFiltered'
    | 'lintTruncated'
  >,
): RepoRuntimeGaps {
  return {
    storiesCapped: runtime.storiesCapped === true,
    // No stories and no dev-server pages: only the static lint ran.
    lintOnly: runtime.pages === 0,
    budgetExhausted: runtime.budgetExhausted === true,
    bootCrawlCapped: runtime.bootCrawlCapped === true,
    runtimeFailed: runtime.runtimeFailed === true,
    // repo.storyFilter chose the stories; repo.maxFiles/maxFileBytes left files unlinted.
    storyFiltered: runtime.storyFiltered === true,
    lintTruncated: runtime.lintTruncated === true,
  };
}

/**
 * True when a crawl stopped at its page limit (`crawl.maxPages`), so linked pages were left
 * unchecked: crawling was on and the scan reached that many distinct page URLs.
 */
export function crawlCapped(
  result: Pick<ScanResult, 'pages'>,
  crawl: { enabled: boolean; maxPages: number },
): boolean {
  return crawl.enabled && new Set(result.pages.map((p) => p.url)).size >= crawl.maxPages;
}
