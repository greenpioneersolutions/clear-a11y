import type { CoverageScope } from '@clear-a11y/core';

/** Flags that limit which files, stories or routes a scan looks at. */
export interface ScopeNarrowingFlags {
  changed?: unknown;
  since?: unknown;
  routes?: unknown;
  /** `--max-stories`: a story cap leaves stories unchecked. */
  maxStories?: unknown;
  /** The repo scan hit the story limit (default 50) even without `--max-stories`. */
  storiesCapped?: boolean;
  /** `--previous`: a retest only re-checks what the earlier report held. */
  previous?: unknown;
  /** `--engines <list>`: running only some engines leaves the other engines' findings unchecked. */
  engines?: readonly string[];
}

/** An empty `--engines` list narrows nothing, so only a non-empty list counts as set. */
const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

const isSet = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== false && value !== '' && !isEmptyList(value);

/**
 * Coverage scope of a `scan` run for run analytics: `full` only for a repo target with no flag or
 * story cap that narrows what is scanned. Every URL scan is `partial` (only the listed pages were checked).
 */
export function cliScanScope(
  target: { kind: 'url' | 'repo' },
  flags: ScopeNarrowingFlags,
): CoverageScope {
  if (target.kind !== 'repo') return 'partial';
  const narrowed = [
    flags.changed,
    flags.since,
    flags.routes,
    flags.maxStories,
    flags.storiesCapped,
    flags.previous,
    flags.engines,
  ].some(isSet);
  return narrowed ? 'partial' : 'full';
}
