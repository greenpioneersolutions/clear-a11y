import type { CoverageScope } from '@clear-a11y/core';
import type { RunNarrowing } from '@clear-a11y/runner';

/** Flags and scan outcomes that limit which files, stories, routes, pages or engines a scan looked at. */
export interface ScopeNarrowingFlags {
  changed?: unknown;
  since?: unknown;
  routes?: unknown;
  /** `--max-stories`: a story cap leaves stories unchecked. */
  maxStories?: unknown;
  /** The repo scan hit the story limit (default 50) even without `--max-stories`. */
  storiesCapped?: boolean;
  /** A crawl stopped at its page limit (`--max-pages`), so linked pages were left unchecked. */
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
  /** The config switches off an engine (or check) that runs by default (`enginesNarrowedByConfig`). */
  enginesOff?: boolean;
  /** `--previous`: a retest only re-checks what the earlier report held. */
  previous?: unknown;
  /** `--engines <list>`: running only some engines leaves the other engines' findings unchecked. */
  engines?: readonly string[];
}

/** An empty `--engines` list narrows nothing, so only a non-empty list counts as set. */
const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

const isSet = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== false && value !== '' && !isEmptyList(value);

/** How the flags narrow a run: `engines` wins over `pages`; undefined when nothing narrows it. */
export function cliNarrowing(flags: ScopeNarrowingFlags): RunNarrowing | undefined {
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
    flags.previous,
  ].some(isSet);
  return pages ? 'pages' : undefined;
}

/**
 * Coverage of a `scan` run for run analytics: scope `full` only for a repo target with no flag or
 * cap that narrows what is scanned. Every URL scan is `partial` (only the listed pages were
 * checked), and so is every app scan (only the listed screens were). `narrowed` tells the event builder how the run was narrowed, so it stays `partial`
 * whatever `analytics.scope` says and, for `engines`, sends no page hashes.
 */
export function cliScanScope(
  target: { kind: 'url' | 'repo' | 'app' },
  flags: ScopeNarrowingFlags,
): { scope: CoverageScope; narrowed?: RunNarrowing } {
  const narrowed = cliNarrowing(flags);
  const scope: CoverageScope = target.kind === 'repo' && !narrowed ? 'full' : 'partial';
  return { scope, ...(narrowed ? { narrowed } : {}) };
}
