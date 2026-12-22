import { z } from 'zod';
import { FindingSchema, type Finding } from './finding.js';
import type { IncompletePageReason } from './report.js';

/**
 * Retest (ADR 0016): a new scan checks every finding of a previous report and gives each one a
 * status. Stateless: the previous report is the input, the new report says what was handled.
 *
 * - `resolved`: the rule no longer fires and the fix checks for the recommended fix pass.
 * - `resolved-differently`: the issue is gone, but not the way the report recommended. Counts as
 *   fixed; the note says what differs.
 * - `still-open`: the same issue is still there (the rule fires again, or the fix checks show it).
 * - `changed`: the original issue is gone, but a different issue now exists on that element.
 * - `element-removed`: the element can't be found any more. A person confirms it was intended.
 * - `not-verifiable`: the page, state or viewport could not be re-opened, the engine that found it
 *   did not run, or it is a manual finding with no automated check. A person answers a yes/no
 *   question.
 */
export const RETEST_STATUSES = [
  'resolved',
  'resolved-differently',
  'still-open',
  'changed',
  'element-removed',
  'not-verifiable',
] as const;
export const RetestStatusSchema = z.enum(RETEST_STATUSES);
export type RetestStatus = z.infer<typeof RetestStatusSchema>;

/** Statuses that count as fixed. */
export const FIXED_STATUSES: readonly RetestStatus[] = ['resolved', 'resolved-differently'];

/**
 * How the element of a previous finding was found again: its old selector, the source file and
 * line (repo findings, or source attributes in the page), its role plus accessible name, or its
 * text. `none` when it was not found (or, for repo runtime pages, not looked up).
 */
export const LOCATE_METHODS = ['selector', 'source', 'role-name', 'text', 'none'] as const;
export const LocateMethodSchema = z.enum(LOCATE_METHODS);
export type LocateMethod = z.infer<typeof LocateMethodSchema>;

/** One check that proves (or disproves) the recommended fix, e.g. "Enter activates it". */
export const FixCheckSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** `null` when the check could not be decided (nothing observable happened). */
  passed: z.boolean().nullable(),
  detail: z.string().optional(),
});
export type FixCheck = z.infer<typeof FixCheckSchema>;

/**
 * What the fix checks concluded: the recommended fix is in place, a different fix works, the
 * problem is still there, or the checks could not decide.
 */
export const FIX_OUTCOMES = ['recommended', 'alternative', 'unfixed', 'inconclusive'] as const;
export type FixOutcome = (typeof FIX_OUTCOMES)[number];

export interface FixVerification {
  outcome: FixOutcome;
  checks: FixCheck[];
  /** One sentence for the report, e.g. "Fixed with tabindex and key handlers, not a <button>." */
  note?: string;
}

export const RetestItemSchema = z.object({
  /** The finding from the previous report (or the guided-review export), unchanged. */
  previous: FindingSchema,
  status: RetestStatusSchema,
  locatedBy: LocateMethodSchema,
  /** Selector of the element in the new scan, when it was found. */
  currentSelector: z.string().optional(),
  /** Findings of the new report on this element: the same issue, or the different one. */
  currentFindingIds: z.array(z.string()),
  checks: z.array(FixCheckSchema),
  /** What happened, in one or two sentences. */
  note: z.string(),
  /** For `element-removed` and `not-verifiable`: the yes/no question a person answers. */
  question: z.string().optional(),
  /** True for findings a tester logged by hand (from a guided-review export). */
  manual: z.boolean().optional(),
});
export type RetestItem = z.infer<typeof RetestItemSchema>;

/** Which report this one was compared against, so a chain of retests stays traceable. */
export const PreviousReportRefSchema = z.object({
  /** File name of the previous report as given (never an absolute path). */
  file: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  tool: z.object({ name: z.string(), version: z.string() }),
  /** Findings in the previous report. */
  findings: z.number().int().nonnegative(),
  /** File name of the guided-review export whose manual findings were retested, if any. */
  review: z.string().optional(),
  /** Manual findings read from the review export. */
  manualFindings: z.number().int().nonnegative().optional(),
});
export type PreviousReportRef = z.infer<typeof PreviousReportRefSchema>;

export const RetestSummarySchema = z.object({
  previous: PreviousReportRefSchema,
  counts: z.record(RetestStatusSchema, z.number().int().nonnegative()),
  items: z.array(RetestItemSchema),
  /** Findings in this report that were not in the previous one. */
  newFindingIds: z.array(z.string()),
});
export type RetestSummary = z.infer<typeof RetestSummarySchema>;

/** Everything the runner measured about one previous finding. Pure input to `decideRetestStatus`. */
export interface RetestFacts {
  /** A tester logged it by hand and no automated rule covers it. */
  manualOnly?: boolean;
  /**
   * The engine that produced the finding ran in this retest and finished on the finding's page
   * view: false when it was not run, failed there or did not finish there (`engineStopped`).
   */
  engineRan: boolean;
  /**
   * Why `engineRan` is false although the engine was run: it failed on the finding's page view
   * (`error`), or an `incompletePages` entry covers the finding there (`time-budget`, `cap`,
   * `incomplete` or `too-little-text`, ADR 0026).
   */
  engineStopped?: 'error' | IncompletePageReason;
  /** Why the page (or viewport) could not be re-opened, when it couldn't. */
  pageError?: string;
  /** The finding's state was reached again (always true for the default state). */
  stateReached: boolean;
  locatedBy: LocateMethod;
  /** The element can't be looked up live (repo runtime pages are closed after the scan). */
  relocationUnavailable?: boolean;
  /** Current findings of the same rule on the element. */
  sameRule: readonly Finding[];
  /** Current findings of other rules on the element that the previous report did not have. */
  otherRules: readonly Finding[];
  /** Fix checks, run when the rule no longer fires and the element was found. */
  verification?: FixVerification;
}

export interface RetestDecision {
  status: RetestStatus;
  note: string;
  question?: string;
}

const where = (f: Finding) =>
  `${f.target.selector} on ${f.page.url}${f.page.state !== 'default' ? ` (state ${f.page.state})` : ''}`;

const ENGINE_NOT_FINISHED: Record<'not-run' | 'error' | IncompletePageReason, string> = {
  'not-run': 'did not run in this retest',
  error: 'failed on this page in this retest',
  'time-budget': 'did not finish on this page in this retest (it ran out of its time budget)',
  cap: 'stopped at its cap on this page in this retest',
  incomplete: 'did not finish on this page in this retest',
  'too-little-text': 'found too little text on this page to check it in this retest',
};

const failedChecks = (v: FixVerification | undefined, passed: boolean | null) =>
  (v?.checks ?? []).filter((c) => c.passed === passed).map((c) => c.label.toLowerCase());

/**
 * Assigns the retest status for one previous finding from what the runner measured. Order
 * matters: a finding that can't be re-checked is never called fixed, and the same rule firing
 * again always wins over relocation and fix checks.
 */
export function decideRetestStatus(previous: Finding, facts: RetestFacts): RetestDecision {
  const ask = (q: string): string => `${q} (${where(previous)})`;
  if (facts.manualOnly)
    return {
      status: 'not-verifiable',
      note: 'A tester logged this by hand and no automated check covers it.',
      question: ask(`Is this fixed: "${previous.message}"?`),
    };
  if (facts.pageError)
    return {
      status: 'not-verifiable',
      note: `The page could not be re-opened: ${facts.pageError}`,
      question: ask('The page could not be loaded. Is the issue fixed when you check by hand?'),
    };
  if (!facts.engineRan)
    return {
      status: 'not-verifiable',
      note: `${previous.engine} ${ENGINE_NOT_FINISHED[facts.engineStopped ?? 'not-run']}, so ${previous.ruleId} was not re-checked.`,
      question: ask(`Is this fixed: "${previous.message}"?`),
    };
  if (facts.sameRule.length)
    return {
      status: 'still-open',
      note: `${previous.ruleId} still fires on this element.`,
    };
  if (facts.locatedBy === 'none' && !facts.relocationUnavailable) {
    if (!facts.stateReached)
      return {
        status: 'not-verifiable',
        note: `The state "${previous.page.state}" could not be opened again, so the element was not checked.`,
        question: ask(
          'The state could not be reopened. Is the issue fixed when you check by hand?',
        ),
      };
    return {
      status: 'element-removed',
      note: 'The element could not be found by its selector, source location, role and name, or text.',
      question: ask('The element is gone. Was it removed (or replaced) on purpose?'),
    };
  }
  if (facts.otherRules.length) {
    const rules = [...new Set(facts.otherRules.map((f) => f.ruleId))].join(', ');
    return {
      status: 'changed',
      note: `${previous.ruleId} no longer fires, but the element now has a different issue: ${rules}.`,
    };
  }
  const v = facts.verification;
  if (v?.outcome === 'unfixed')
    return {
      status: 'still-open',
      note: `${previous.ruleId} no longer fires, but the fix checks show the problem is still there: ${failedChecks(v, false).join('; ')} failed.`,
    };
  if (v?.outcome === 'inconclusive')
    return {
      status: 'not-verifiable',
      note: `${previous.ruleId} no longer fires, but these fix checks could not be decided: ${failedChecks(v, null).join('; ')}.`,
      question: ask(
        `${previous.ruleId} no longer fires. Does the fix work when you check by hand (${failedChecks(v, null).join('; ')})?`,
      ),
    };
  if (v?.outcome === 'alternative')
    return {
      status: 'resolved-differently',
      note: v.note ?? 'The issue is gone, but not in the way the report recommended.',
    };
  const how = facts.relocationUnavailable
    ? ' The element was not looked up again (repo runtime pages are closed after the scan).'
    : '';
  return {
    status: 'resolved',
    note: v?.checks.length
      ? `${previous.ruleId} no longer fires and every fix check passed.${how}`
      : `${previous.ruleId} no longer fires. This rule has no extra fix checks.${how}`,
  };
}

/** Counts items by status (every status present, zero when none). */
export function countRetestStatuses(
  items: readonly Pick<RetestItem, 'status'>[],
): Record<RetestStatus, number> {
  const counts = Object.fromEntries(RETEST_STATUSES.map((s) => [s, 0])) as Record<
    RetestStatus,
    number
  >;
  for (const item of items) counts[item.status]++;
  return counts;
}

const samePageView = (a: Finding, b: Finding) =>
  a.page.url === b.page.url && a.page.viewport === b.page.viewport;

/** A current finding is in the previous finding's state, or in the default state of that page. */
const sameStateOrDefault = (previous: Finding, current: Finding) =>
  current.page.state === previous.page.state || current.page.state === 'default';

/**
 * Current findings on the element of `previous`: same page and viewport, same or default state,
 * and a selector in `selectors` (the old selector and, when relocated, the new one). Splits them
 * into the same rule and other rules; other rules that the previous report already had on the
 * element are not a change.
 */
export function findingsOnElement(
  previous: Finding,
  current: readonly Finding[],
  selectors: readonly string[],
  previousAll: readonly Finding[] = [],
): { sameRule: Finding[]; otherRules: Finding[] } {
  const on = current.filter(
    (c) =>
      samePageView(previous, c) &&
      sameStateOrDefault(previous, c) &&
      selectors.includes(c.target.selector),
  );
  const knownBefore = new Set(
    previousAll
      .filter((p) => samePageView(previous, p) && selectors.includes(p.target.selector))
      .map((p) => p.ruleId),
  );
  return {
    sameRule: on.filter((c) => c.ruleId === previous.ruleId),
    otherRules: on.filter((c) => c.ruleId !== previous.ruleId && !knownBefore.has(c.ruleId)),
  };
}

/** Lines a source finding may move (code added or removed above it) and still be the same one. */
export const SOURCE_LINE_TOLERANCE = 20;

/**
 * Pairs previous source findings (repo lint: `page.state === "source"`) with current ones of the
 * same rule in the same file, one to one, closest line first, within `SOURCE_LINE_TOLERANCE`.
 * Returns previous id -> current finding.
 */
export function matchSourceFindings(
  previous: readonly Finding[],
  current: readonly Finding[],
  tolerance = SOURCE_LINE_TOLERANCE,
): Map<string, Finding> {
  const line = (f: Finding) => f.source?.line ?? 0;
  const pairs: Array<{ p: Finding; c: Finding; d: number }> = [];
  for (const p of previous)
    for (const c of current)
      if (p.ruleId === c.ruleId && p.page.url === c.page.url) {
        const d = Math.abs(line(p) - line(c));
        if (d <= tolerance) pairs.push({ p, c, d });
      }
  pairs.sort((a, b) => a.d - b.d || a.p.id.localeCompare(b.p.id) || a.c.id.localeCompare(b.c.id));
  const out = new Map<string, Finding>();
  const used = new Set<string>();
  for (const { p, c } of pairs) {
    if (out.has(p.id) || used.has(c.id)) continue;
    out.set(p.id, c);
    used.add(c.id);
  }
  return out;
}

/**
 * Findings of the new report that were not in the previous one: not the same id, and not matched
 * to a previous finding as the same issue (a relocated `still-open` element gets a new id).
 */
export function newFindingIds(
  previous: readonly Finding[],
  current: readonly Finding[],
  items: readonly RetestItem[],
): string[] {
  const before = new Set(previous.map((f) => f.id));
  const sameIssue = new Set(
    items.filter((i) => i.status === 'still-open').flatMap((i) => i.currentFindingIds),
  );
  return current.filter((f) => !before.has(f.id) && !sameIssue.has(f.id)).map((f) => f.id);
}
