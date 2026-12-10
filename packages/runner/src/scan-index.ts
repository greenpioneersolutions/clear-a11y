import { randomUUID } from 'node:crypto';
import {
  SCAN_INDEX_MAX_PAGE_VIEWS,
  SCAN_INDEX_SCHEMA_VERSION,
  type OptInFamily,
  type RunEventSource,
  type RunEventTargetType,
  type ScanIndexEntryDraft,
  type ScanResult,
} from '@clear-a11y/core';
import type { RunNarrowing } from './analytics/event.js';
import { pageViewCoverage } from './analytics/page-hash.js';
import { incompleteFamiliesOf, orderFamilies } from './incomplete-families.js';

/** What the entry point knows about a scan that its result doesn't say. */
export interface IndexEntryContext {
  /** Which entry point ran the scan. */
  source: RunEventSource;
  /** What was scanned. */
  target: RunEventTargetType;
  /** How options narrowed the scan (`scanNarrowing`). Undefined: nothing narrowed it. */
  narrowed?: RunNarrowing;
  /** Opt-in families that were on for the scan (`optInFromConfig`). */
  optIn: readonly OptInFamily[];
  /** The id the entry point already uses for the scan. Default: a new UUID. */
  scanId?: string;
}

export type IndexEntryResult = Pick<
  ScanResult,
  'finishedAt' | 'pages' | 'errors' | 'incompletePages' | 'incompleteFamilies' | 'findings'
>;

/**
 * Builds a scan index entry (RFC 0002) from a scan result, without `report`: the reporter fills
 * that in when it writes the report and appends the entry (`writeReports` with `index`).
 *
 * - `pages`: page views every engine finished cleanly, by the same rule as run analytics
 *   (`coveredPageKeys`). A scan narrowed to some engines still lists them; coverage decides what
 *   that means.
 * - `incomplete`: the other page views of the scan (load errors, engine errors, unfinished work of
 *   an engine outside the opt-in families). Omitted when empty.
 * - At most `SCAN_INDEX_MAX_PAGE_VIEWS` page views in all, covered ones first; when some are cut,
 *   `pagesTruncated` is set.
 * - `optIn`: the given families minus the ones that did not finish, as for run events.
 */
export function buildIndexEntry(
  result: IndexEntryResult,
  context: IndexEntryContext,
): ScanIndexEntryDraft {
  const { covered, incomplete } = pageViewCoverage(result);
  const pages = covered.slice(0, SCAN_INDEX_MAX_PAGE_VIEWS);
  const rest = incomplete.slice(0, SCAN_INDEX_MAX_PAGE_VIEWS - pages.length);
  const truncated = pages.length + rest.length < covered.length + incomplete.length;

  // A family only counts when it ran in full (ADR 0026), the same rule as `buildRunEvent`.
  const unfinished = incompleteFamiliesOf([], result, result.incompleteFamilies);
  const optIn = orderFamilies(context.optIn.filter((family) => !unfinished.includes(family)));

  const counts = { violation: 0, likely: 0, needsReview: 0 };
  for (const finding of result.findings) {
    if (finding.tier === 'violation') counts.violation++;
    else if (finding.tier === 'likely') counts.likely++;
    else counts.needsReview++;
  }

  const finished = new Date(result.finishedAt);
  return {
    v: SCAN_INDEX_SCHEMA_VERSION,
    scanId: context.scanId ?? randomUUID(),
    finishedAt: (Number.isNaN(finished.getTime()) ? new Date() : finished).toISOString(),
    source: context.source,
    target: context.target,
    ...(context.narrowed ? { narrowed: context.narrowed } : {}),
    pages,
    ...(rest.length > 0 ? { incomplete: rest } : {}),
    ...(truncated ? { pagesTruncated: true as const } : {}),
    optIn,
    counts,
  };
}
