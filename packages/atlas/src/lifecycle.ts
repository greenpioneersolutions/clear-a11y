import {
  engineStoppedOn,
  familyOfEngine,
  optInFamilyOf,
  type Finding,
  type IncompletePage,
  type OptInFamily,
  type ScanError,
  type Tier,
} from '@clear-a11y/core';

/**
 * The finding lifecycle for one page at one viewport (RFC 0003, ADR 0026, ADR 0031), as a pure
 * replay over the scans that looked at it, oldest first.
 *
 * A finding missing from a later scan becomes `fixed` only when one of these holds:
 * - the scan moves the lifecycle (`lifecycle`: a lifecycle source, not a report folder imported
 *   without an index entry), wasn't narrowed to some engines or pages, loaded the finding's page,
 *   state and viewport without error, no engine error or unfinished-work entry covers the finding
 *   (`engineStoppedOn`), and, for a finding of an opt-in family (`ai/`, `pdf/`, `persona/`), the
 *   scan finished that family;
 * - a retest listed it as fixed.
 *
 * Otherwise a missing finding that was open becomes `not-rechecked`: the scan couldn't prove it
 * gone. A finding that shows up again is `open`, even after it was fixed.
 */

export const FINDING_STATUSES = ['open', 'fixed', 'not-rechecked'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** One scan's view of the page at this viewport. */
export interface PageScan {
  scanId: string;
  /** When the scan finished (ISO 8601). Scans are replayed in the order given. */
  finishedAt: string;
  /** The scan may mark findings fixed (see the module comment). */
  lifecycle: boolean;
  /** Options narrowed the scan (`engines` or `pages`, ADR 0031): it proves nothing fixed. */
  narrowed: boolean;
  /** Opt-in families the scan finished. */
  optIn: readonly OptInFamily[];
  /** States of the page the scan loaded without error at this viewport. Empty if it failed. */
  loadedStates: readonly string[];
  /** Engine errors and unfinished-work entries for this page and viewport. */
  errors: readonly ScanError[];
  incompletePages: readonly IncompletePage[];
  /** Findings the scan reported on this page and viewport. */
  findings: readonly Finding[];
  /** Ids of findings on this page and viewport that a retest in this scan listed as fixed. */
  retestFixed: readonly string[];
}

export interface FindingStatusRow {
  findingId: string;
  /** The finding as last reported. */
  finding: Finding;
  status: FindingStatus;
  firstSeenScan: string;
  firstSeenAt: string;
  lastSeenScan: string;
  lastSeenAt: string;
  /** The scan that proved it fixed, while `status` is `fixed`. */
  fixedInScan?: string;
  /** Tier as last reported, for quick filtering. */
  tier: Tier;
}

const familyOf = (f: Finding): OptInFamily | undefined =>
  familyOfEngine(f.engine) ?? optInFamilyOf(f.ruleId);

/** True when `scan` looked again for `f` and could have found it (see the module comment). */
export function scanProvesGone(scan: PageScan, f: Finding): boolean {
  if (!scan.lifecycle || scan.narrowed) return false;
  if (!scan.loadedStates.includes(f.page.state)) return false;
  if (engineStoppedOn({ errors: [...scan.errors], incompletePages: [...scan.incompletePages] }, f))
    return false;
  const family = familyOf(f);
  return family === undefined || scan.optIn.includes(family);
}

/** Replays `scans` (oldest first) and returns each finding's status, in first-seen order. */
export function replayFindingStatus(scans: readonly PageScan[]): FindingStatusRow[] {
  const rows = new Map<string, FindingStatusRow>();
  for (const scan of scans) {
    const present = new Set<string>();
    for (const f of scan.findings) {
      present.add(f.id);
      const row = rows.get(f.id);
      if (row) {
        row.finding = f;
        row.tier = f.tier;
        row.status = 'open';
        row.lastSeenScan = scan.scanId;
        row.lastSeenAt = scan.finishedAt;
        delete row.fixedInScan;
      } else {
        rows.set(f.id, {
          findingId: f.id,
          finding: f,
          status: 'open',
          firstSeenScan: scan.scanId,
          firstSeenAt: scan.finishedAt,
          lastSeenScan: scan.scanId,
          lastSeenAt: scan.finishedAt,
          tier: f.tier,
        });
      }
    }
    for (const row of rows.values()) {
      if (present.has(row.findingId) || row.status === 'fixed') continue;
      if (scan.retestFixed.includes(row.findingId) || scanProvesGone(scan, row.finding)) {
        row.status = 'fixed';
        row.fixedInScan = scan.scanId;
      } else {
        row.status = 'not-rechecked';
      }
    }
  }
  return [...rows.values()];
}
