import {
  FIXED_STATUSES,
  RunDiffSchema,
  ScanResultSchema,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';

/** What `clear-a11y issues` was given: a report, a retest result or a run diff. */
export type TicketInputKind = 'report' | 'retest' | 'diff';

export interface ResolvedFinding {
  finding: Finding;
  /** Retest status (`resolved`, `resolved-differently`) or `fixed` from a run diff. */
  status: string;
  /** One sentence from the retest, when there is one. */
  note?: string;
}

export interface TicketInput {
  kind: TicketInputKind;
  /** Findings that may get a ticket (before the tier filter). */
  findings: Finding[];
  /** Every finding still present in the newest run: their tickets must stay open. */
  current: Finding[];
  /** Findings a retest or diff marks fixed: candidates for `--close-resolved`. */
  resolved: ResolvedFinding[];
  /**
   * Earlier findings a retest or diff could not mark fixed: a diff's `unverified` findings (their
   * page, state or viewport was not scanned again) and retest items that are not resolved. They
   * keep grouped tickets open, so an instance ticket isn't closed because one page was fixed while
   * another wasn't checked.
   */
  unsettled: Finding[];
  scanKind: 'url' | 'repo';
  /** Repo root of a repo scan (from the `repo:` target). */
  repoRoot?: string;
  /** Tool version that produced the input. */
  toolVersion?: string;
  /** When the newest run finished. With `targets`, it names the scan a review session reviewed. */
  finishedAt: string;
  /** What the newest run scanned (URLs, `repo:` paths, `app://` ids). */
  targets: string[];
}

export interface ParseInputOptions {
  /** For a retest result: only file findings that are new since the previous report. */
  newOnly?: boolean;
}

function repoOf(targets: readonly string[]): string | undefined {
  return targets.find((t) => t.startsWith('repo:'))?.slice('repo:'.length);
}

function fromScan(result: ScanResult, options: ParseInputOptions): TicketInput {
  const repoRoot = repoOf(result.targets);
  const base = {
    current: result.findings,
    scanKind: repoRoot ? ('repo' as const) : ('url' as const),
    ...(repoRoot ? { repoRoot } : {}),
    toolVersion: result.tool.version,
    finishedAt: result.finishedAt,
    targets: result.targets,
  };
  if (!result.retest) {
    if (options.newOnly)
      throw new Error(
        '--new-only needs a retest result (clear-a11y retest) or a diff (clear-a11y diff --json); this is a plain report, where every finding is new.',
      );
    return { kind: 'report', findings: result.findings, resolved: [], unsettled: [], ...base };
  }
  const fresh = new Set(result.retest.newFindingIds);
  return {
    kind: 'retest',
    findings: options.newOnly ? result.findings.filter((f) => fresh.has(f.id)) : result.findings,
    resolved: result.retest.items
      .filter((i) => FIXED_STATUSES.includes(i.status))
      .map((i) => ({ finding: i.previous, status: i.status, note: i.note })),
    unsettled: result.retest.items
      .filter((i) => !FIXED_STATUSES.includes(i.status))
      .map((i) => i.previous),
    ...base,
  };
}

/**
 * Reads the JSON given to `clear-a11y issues`: a report.json from `scan`, a retest result (a
 * report with a `retest` block) or a run diff from `clear-a11y diff --json`. A diff files only its
 * new findings; its fixed findings can close tickets.
 */
export function parseTicketInput(json: string, options: ParseInputOptions = {}): TicketInput {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    throw new Error(`The input is not JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const isDiff =
    typeof data === 'object' &&
    data !== null &&
    'new' in data &&
    'fixed' in data &&
    'current' in data;
  if (isDiff) {
    const parsed = RunDiffSchema.safeParse(data);
    if (!parsed.success)
      throw new Error(`The input looks like a run diff but is not valid: ${parsed.error.message}`);
    const diff = parsed.data;
    const repoRoot = repoOf(diff.current.targets);
    return {
      kind: 'diff',
      findings: diff.new,
      current: [...diff.new, ...diff.recurring],
      resolved: diff.fixed.map((f) => ({ finding: f, status: 'fixed' })),
      unsettled: diff.unverified,
      scanKind: repoRoot ? 'repo' : 'url',
      ...(repoRoot ? { repoRoot } : {}),
      finishedAt: diff.current.finishedAt,
      targets: diff.current.targets,
    };
  }
  const parsed = ScanResultSchema.safeParse(data);
  if (!parsed.success)
    throw new Error(
      `The input is neither a Clear A11Y report.json nor a diff from "clear-a11y diff --json": ${parsed.error.message}`,
    );
  return fromScan(parsed.data, options);
}
