import type { Finding } from '@clear-a11y/core';
import { evidenceChanges } from './carry.js';
import type { ReviewSession } from './schema.js';

/**
 * Reading a session's decisions from outside guided review (#177: ticket export). Read only: the
 * session is never changed, and its storage format is the one in schema.ts.
 */

/** A reviewer's decision on one finding. Skips are not decisions, so they are never listed. */
export interface DecidedVerdict {
  verdict: 'confirmed' | 'rejected';
  decidedAt: string;
  /**
   * Set when one group decision covered this finding and the other instances of the same problem
   * (`all` or `spot-check`, and no spot-check overruled it). `instances` counts every instance the
   * decision covered, the representative included; `spotChecks` the instances opened to check it.
   */
  group?: { key: string; instances: number; spotChecks: number };
}

export interface DecidedVerdicts {
  /** The session the verdicts come from. */
  session: string;
  /** Decisions keyed by finding id, only for the findings given. */
  verdicts: Record<string, DecidedVerdict>;
  /**
   * Findings the session decided whose evidence has changed since (another scan, a different
   * element or measurement): their verdict is not used, the same rule as carrying verdicts (#178).
   */
  changed: string[];
}

/**
 * The session's confirmed and rejected verdicts on `findings`, matched by finding id. A verdict is
 * used only when the session saw the same finding with the same instance key and evidence
 * (`evidenceChanges`), so a session from another scan never decides a finding that changed. Pure.
 */
export function decidedVerdicts(
  session: ReviewSession,
  findings: readonly Finding[],
): DecidedVerdicts {
  const seen = new Map(session.findings.map((f) => [f.id, f]));
  const out: DecidedVerdicts = { session: session.id, verdicts: {}, changed: [] };
  for (const f of findings) {
    if (!Object.hasOwn(session.verdicts, f.id)) continue;
    const v = session.verdicts[f.id];
    const before = seen.get(f.id);
    if (!v || v.verdict === 'skipped' || !before) continue;
    if (evidenceChanges(before, f).length) {
      out.changed.push(f.id);
      continue;
    }
    const key = v.group?.key;
    const d =
      key && session.groups && Object.hasOwn(session.groups, key) ? session.groups[key] : undefined;
    const group =
      key &&
      d &&
      d.mode !== 'one-by-one' &&
      !d.overruledBy &&
      d.verdict === v.verdict &&
      d.members.includes(f.id)
        ? { key, instances: d.members.length, spotChecks: d.spotChecks.length }
        : undefined;
    out.verdicts[f.id] = {
      verdict: v.verdict,
      decidedAt: v.decidedAt,
      ...(group ? { group } : {}),
    };
  }
  return out;
}

/** The scan a session is matched against: when it finished and what it scanned. */
export interface ScanIdentity {
  finishedAt: string;
  targets: readonly string[];
}

/**
 * True when the session reviewed this scan: its source report finished at the same time and
 * scanned the same targets (in any order). Pure.
 */
export function reviewsScan(session: ReviewSession, scan: ScanIdentity): boolean {
  if (session.source.scannedAt !== scan.finishedAt) return false;
  const sorted = (xs: readonly string[]) => JSON.stringify([...xs].sort());
  return sorted(session.source.targets) === sorted(scan.targets);
}

export interface LoggedIssues {
  /** The session the issues come from. */
  session: string;
  /** Issues the tester logged, to file as tickets. Empty when `otherScan`. */
  findings: Finding[];
  /**
   * How many issues were left out because the session reviewed another scan: they were seen on
   * that scan's pages, and nothing has checked them since. File them from that scan's report.
   */
  otherScan: number;
}

/**
 * The issues a tester logged in a session (#182), for ticket export. Only when the session
 * reviewed `scan`; otherwise none, with the count left out. Read only. Pure.
 */
export function loggedIssues(session: ReviewSession, scan: ScanIdentity): LoggedIssues {
  const same = reviewsScan(session, scan);
  return {
    session: session.id,
    findings: same ? [...session.manual] : [],
    otherScan: same ? 0 : session.manual.length,
  };
}
