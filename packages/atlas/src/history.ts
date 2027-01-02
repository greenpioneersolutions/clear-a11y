import {
  diffScans,
  summarize,
  TIER_RANK,
  TIERS,
  type Finding,
  type RunDiff,
  type ScanResult,
  type Tier,
} from '@clear-a11y/core';
import { scanProvesGone, type PageScan } from './lifecycle.js';

/**
 * History and comparisons (RFC 0003, delivery step 3). Atlas keeps every scan's page views, so
 * any two scans, of the whole site or of one page, can be compared with `diffScans` (ADR 0006)
 * without the report files.
 */

/** One stored page view of a scan: a page at one viewport, as the lifecycle replays it. */
export interface StoredView extends PageScan {
  /** Normalized URL (`normalizeUrl`). */
  url: string;
  viewport: string;
}

/** What Atlas holds of one scan, whole or limited to some page views. */
export interface ScanSlice {
  scanId: string;
  finishedAt: string;
  toolVersion: string;
  targets: string[];
  views: StoredView[];
}

/**
 * Rebuilds the parts of a `ScanResult` that `diffScans` reads from a stored slice: pages with the
 * states they loaded, findings, engine errors and unfinished work. Atlas doesn't keep a scan's
 * start time, so `startedAt` is its finish time.
 */
export function sliceToScanResult(slice: ScanSlice): ScanResult {
  const findings = slice.views.flatMap((v) => v.findings);
  return {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: slice.toolVersion },
    startedAt: slice.finishedAt,
    finishedAt: slice.finishedAt,
    targets: slice.targets,
    pages: slice.views.map((v) => ({
      url: v.url,
      viewport: v.viewport,
      states: [...v.loadedStates],
      ...(v.loadedStates.length === 0 ? { error: 'The page did not load in this scan.' } : {}),
    })),
    findings,
    errors: slice.views.flatMap((v) => v.errors),
    incompletePages: slice.views.flatMap((v) => v.incompletePages),
    summary: summarize(findings),
  };
}

const viewKey = (url: string, viewport: string) => JSON.stringify([url, viewport]);

/** Sorts like `diffScans`: tier, then URL, selector, rule and id. */
export const compareFindings = (a: Finding, b: Finding): number =>
  TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
  a.page.url.localeCompare(b.page.url) ||
  a.target.selector.localeCompare(b.target.selector) ||
  a.ruleId.localeCompare(b.ruleId) ||
  a.id.localeCompare(b.id);

const countTiers = (findings: readonly Finding[]): Record<Tier, number> => {
  const counts = Object.fromEntries(TIERS.map((t) => [t, 0])) as Record<Tier, number>;
  for (const f of findings) counts[f.tier]++;
  return counts;
};

/**
 * Compares two stored scans with `diffScans`, then applies the Atlas lifecycle rules (ADR 0026,
 * ADR 0031) to what it calls fixed: a finding gone from `current` stays `fixed` only when the
 * current scan could prove it gone (`scanProvesGone`: a lifecycle source, not narrowed, the page
 * view loaded, no engine stop, the opt-in family finished) or a retest in it listed the finding
 * as fixed. Everything else gone moves to `unverified`, so a comparison never claims a fix the
 * finding lifecycle wouldn't.
 *
 * The two scans may be in either order; `baseline` is the one compared against.
 */
export function compareSlices(baseline: ScanSlice, current: ScanSlice): RunDiff {
  const diff = diffScans(sliceToScanResult(baseline), sliceToScanResult(current));
  const views = new Map(current.views.map((v) => [viewKey(v.url, v.viewport), v]));
  const fixed: Finding[] = [];
  const unverified: Finding[] = [...diff.unverified];
  for (const f of diff.fixed) {
    const view = views.get(viewKey(f.page.url, f.page.viewport));
    const proven =
      view !== undefined && (view.retestFixed.includes(f.id) || scanProvesGone(view, f));
    (proven ? fixed : unverified).push(f);
  }
  unverified.sort(compareFindings);
  return {
    ...diff,
    fixed,
    unverified,
    summary: {
      ...diff.summary,
      fixed: fixed.length,
      unverified: unverified.length,
      fixedByTier: countTiers(fixed),
    },
  };
}
