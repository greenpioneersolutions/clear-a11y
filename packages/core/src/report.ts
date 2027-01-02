import { z } from 'zod';
import { OPT_IN_FAMILIES, OptInFamilySchema } from './analytics.js';
import { FindingListSchema, type Finding, type Tier } from './finding.js';
import { PassRecordSchema, ResolvedFindingSchema, type ResolvedFinding } from './pass.js';
import { RetestSummarySchema } from './retest.js';

export const SCAN_RESULT_SCHEMA_VERSION = 1 as const;

export const ScannedPageSchema = z.object({
  url: z.string(),
  viewport: z.string(),
  states: z.array(z.string()),
  title: z.string().optional(),
  error: z.string().optional(),
});
export type ScannedPage = z.infer<typeof ScannedPageSchema>;

export const ScanErrorSchema = z.object({
  url: z.string(),
  state: z.string(),
  viewport: z.string(),
  engine: z.string(),
  message: z.string(),
});
export type ScanError = z.infer<typeof ScanErrorSchema>;

/**
 * Why an engine did not finish its work on a page view (ADR 0026):
 * - `time-budget`: its per-page time budget ran out.
 * - `cap`: any count or read cap that left items unchecked. That covers findings or AI
 *   candidates dropped in page order, and also Tab stops, controls, click candidates and virtual
 *   reader stops left unread, and the iframe limit of a keyboard walk.
 * - `incomplete`: any other gap, from opt-in engines and also from default engines: engine-at
 *   (a failed virtual read), engine-keyboard (a failed click-candidate or listener read, a Tab
 *   cycle that left the page unvisited) and engine-native (a stuck walk).
 * - `too-little-text`: the engine finished, but the page view has too little text for the rule
 *   to judge (engine-at's `at/page-language-mismatch`: fewer letters than language detection
 *   needs). Not a gap (`isGapReason`): it doesn't make a run `partial` (ADR 0026 Amendment 1).
 * An enum so later reasons can be added.
 */
export const INCOMPLETE_PAGE_REASONS = [
  'time-budget',
  'cap',
  'incomplete',
  'too-little-text',
] as const;
export const IncompletePageReasonSchema = z.enum(INCOMPLETE_PAGE_REASONS);
export type IncompletePageReason = z.infer<typeof IncompletePageReasonSchema>;

/**
 * Reasons that say a rule had nothing it could judge on the page view, not that an engine left
 * work undone (ADR 0026 Amendment 1). Their entries still keep diffs and retests from calling a
 * finding of that rule fixed (`stopCoversFinding` uses every entry), but they don't make a run
 * `partial`, don't cost the page view its page hash and aren't counted as gaps by the benchmark.
 */
export const NOT_A_GAP_REASONS = [
  'too-little-text',
] as const satisfies readonly IncompletePageReason[];

/** True when an `incompletePages` entry with this reason is a gap: work an engine left undone. */
export function isGapReason(reason: IncompletePageReason): boolean {
  return !(NOT_A_GAP_REASONS as readonly IncompletePageReason[]).includes(reason);
}

/**
 * One page view (url, state, viewport) where an engine did not finish its work, and why
 * (`IncompletePageReason`, ADR 0026). With `ruleId`, only that rule's findings went unchecked;
 * without it, every finding of the engine did. A record of work not done, not an error: it adds no
 * finding and changes no exit code.
 */
export const IncompletePageSchema = z.object({
  url: z.string(),
  state: z.string(),
  viewport: z.string(),
  engine: z.string(),
  reason: IncompletePageReasonSchema,
  /** The entry covers only findings with this rule id. Absent: every finding of the engine. */
  ruleId: z.string().min(1).optional(),
});
export type IncompletePage = z.infer<typeof IncompletePageSchema>;

/** What identifies an entry, in sort order: url, state, viewport, engine, rule id (`''` if absent). */
const keyParts = (p: IncompletePage): string[] => [
  p.url,
  p.state,
  p.viewport,
  p.engine,
  p.ruleId ?? '',
];

/** The identity of an `incompletePages` entry: its url, state, viewport, engine and rule id. */
export const incompletePageKey = (p: IncompletePage): string => JSON.stringify(keyParts(p));

function compareIncompletePages(a: IncompletePage, b: IncompletePage): number {
  const ka = keyParts(a);
  const kb = keyParts(b);
  for (let i = 0; i < ka.length; i++) {
    const x = ka[i] as string;
    const y = kb[i] as string;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

/**
 * Page views engines reported as cut short (`ScanResult.incompletePages`, ADR 0026): one entry per
 * url, state, viewport, engine and rule id (the first one wins), sorted by them. Every assembler of a
 * ScanResult dedupes with this, so the schema's no-duplicates check holds.
 */
export function orderIncompletePages(entries: Iterable<IncompletePage>): IncompletePage[] {
  // First entry per key wins, so a merged report can show a less informative reason than
  // `runEngine` would; only the retest note wording is affected, not coverage.
  const byKey = new Map<string, IncompletePage>();
  for (const entry of entries) {
    const key = incompletePageKey(entry);
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  return [...byKey.values()].sort(compareIncompletePages);
}

/** `{ incompletePages }` (deduped and sorted) to spread into a ScanResult, or `{}` when empty. */
export const incompletePagesField = (
  entries: readonly IncompletePage[] | undefined,
): { incompletePages?: IncompletePage[] } =>
  entries?.length ? { incompletePages: orderIncompletePages(entries) } : {};

export const ScanSummarySchema = z.object({
  total: z.number().int(),
  byTier: z.record(z.string(), z.number().int()),
  byEngine: z.record(z.string(), z.number().int()),
  bySc: z.record(z.string(), z.number().int()),
  /** `needs-review` findings dropped because a deterministic pass settled them (ADR 0003). */
  resolved: z.number().int().optional(),
});
export type ScanSummary = z.infer<typeof ScanSummarySchema>;

/**
 * A control the state explorer did not activate on a flow page because its accessible name looks
 * like a commitment (pay, place order, delete...; ADR 0035, Consequences) or is destructive.
 */
export const SkippedControlSchema = z.object({
  selector: z.string(),
  /** The control's accessible name (page text: untrusted, redacted like findings). */
  name: z.string(),
});
export type SkippedControl = z.infer<typeof SkippedControlSchema>;

/** One `scan` step of a replayed flow (ADR 0035, section 5). */
export const FlowScanRecordSchema = z.object({
  /** Step number in the flow file, from 1. */
  step: z.number().int().positive(),
  /** The page state its findings carry: `<flow id>/<state label>`. */
  state: z.string(),
  /** `scanned`, or `not-scanned` when the flow stopped (or never started) before this step. */
  status: z.enum(['scanned', 'not-scanned']),
  /** The page's address when it was scanned. */
  url: z.string().optional(),
  /**
   * Engines and runner steps that did not run at this step: engines that change the page and can't
   * run on a replay of the step, engines and steps left without one (state discovery is listed as
   * `engine-states`; the joined checks as `hover-links`, `tab-walk-zoom` and `bypass-navigation`),
   * and engines that would send the page to a model. Each is also listed in `incompletePages`.
   */
  enginesNotRun: z.array(z.string()).optional(),
  /**
   * Why no replay of this step was made for the engines that change the page (ADR 0035,
   * section 4): the flow sets `"restore": "none"`, or, by default, an earlier step presses a
   * control with a commit-like name (Amendment 1). Never holds a typed value.
   */
  replaysSkipped: z.string().optional(),
  /**
   * The step's replays (ADR 0035, Amendment 2): `limit` is how many it was allowed
   * (`flows.maxReplaysPerScan`, or 0 when replays were skipped), `used` how many it made, failed
   * ones included, and `failed` how many of those didn't give a usable page.
   */
  replays: z
    .object({
      limit: z.number().int().nonnegative(),
      used: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
    })
    .optional(),
  /** Controls the state explorer will never activate on this page (commit-like names). */
  skippedControls: z.array(SkippedControlSchema).optional(),
});
export type FlowScanRecord = z.infer<typeof FlowScanRecordSchema>;

/**
 * One flow replayed at one viewport (ADR 0035, section 5): the steps run, where it stopped and
 * why, and the state of each `scan` step. Typed values appear only as their placeholders.
 */
export const FlowRunSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The flow file as named in the config or on the command line, when it came from a file. */
  file: z.string().optional(),
  viewport: z.string(),
  /** `completed`, `stopped` at a failed step, or `not-started` (invalid file, missing values). */
  status: z.enum(['completed', 'stopped', 'not-started']),
  /** Each step that ran, described with placeholders only (`type into label "Password": ${secret:pw}`). */
  steps: z.array(z.object({ step: z.number().int().positive(), description: z.string() })),
  /** Where and why the flow stopped. Never holds a typed value. */
  stopped: z.object({ step: z.number().int().nonnegative(), reason: z.string() }).optional(),
  scans: z.array(FlowScanRecordSchema),
});
export type FlowRun = z.infer<typeof FlowRunSchema>;

/** The canonical scan output. SARIF and HTML reports are derived from it. */
export const ScanResultSchema = z.object({
  schemaVersion: z.literal(SCAN_RESULT_SCHEMA_VERSION),
  tool: z.object({ name: z.string(), version: z.string() }),
  startedAt: z.string(),
  finishedAt: z.string(),
  targets: z.array(z.string()),
  pages: z.array(ScannedPageSchema),
  findings: FindingListSchema,
  errors: z.array(ScanErrorSchema),
  summary: ScanSummarySchema,
  /**
   * Findings dropped because a deterministic engine verified a pass for the same element: a
   * `needs-review` finding with an overlapping success criterion (ADR 0003), or any finding of an
   * overlapping rule settled by a settling rule's pass (ADR 0034). Optional: older results and
   * scans with no pass records omit it.
   */
  resolved: z.array(ResolvedFindingSchema).optional(),
  /**
   * Present when this scan retested a previous report (ADR 0016): one status per previous finding,
   * the new findings, and which report it was compared against. Optional: plain scans omit it.
   */
  retest: RetestSummarySchema.optional(),
  /**
   * Elements an AI judge reviewed and judged sufficient ("checked: sufficient", ADR 0017), as pass
   * records from `ai-*` engines. Never used to drop a finding. Optional: omitted when no AI judge
   * recorded a pass (always, with the default provider `none`).
   */
  checked: z.array(PassRecordSchema).optional(),
  /**
   * Opt-in rule families (`ai`, `pdf`, `persona`, `ocr`, `flash`) that were on but did not finish on every page
   * and state they should have: a failed, capped or out-of-budget AI request, a PDF left
   * unchecked (veraPDF missing, `pdf.maxDocuments`, `pdf.maxBytes`, a failed download), a skipped
   * or failed persona task. Run analytics leaves these out of `coverage.optIn`, so their missing
   * findings never count as fixed (ADR 0026). Each family at most once, in `OPT_IN_FAMILIES`
   * order. Optional: omitted when every family that ran finished, and in older results.
   */
  incompleteFamilies: z
    .array(OptInFamilySchema)
    .max(OPT_IN_FAMILIES.length)
    .refine((list) => new Set(list).size === list.length, { message: 'duplicate family' })
    .optional(),
  /**
   * Page views where an engine did not finish its work: it ran out of its per-page time budget
   * (`time-budget`: `states.budgetMs`, `widgets.budgetMs`, `at.budgetMs`, or engine-visual's
   * implicit budget derived from `timeoutMs`), a count or read cap left items unchecked
   * (`cap`: findings or AI candidates dropped, or Tab stops, controls, click candidates, virtual
   * reader stops or an iframe left unread; optionally for one `ruleId`), or any other gap there
   * (`incomplete`: an opt-in engine's, or a default engine's failed read or early Tab cycle). Run analytics makes such a run `partial` and leaves these page views out of
   * its page hashes, except for entries of opt-in engines (ai, persona), which drop their family
   * from `coverage.optIn` instead (decision 46), and diffs and retests don't count the findings they cover as fixed
   * (`stopCoversFinding`, ADR 0026). A rule that had too little text to judge is listed too
   * (`too-little-text`, optionally for one `ruleId`): diffs and retests treat it the same, but it
   * is not a gap, so it doesn't make the run `partial` or cost the page hash (`isGapReason`,
   * ADR 0026 Amendment 1). Exploration caps (`maxPerKind`, `maxStates`, ...) are not
   * listed. Not an error: no finding, no exit code. At most one entry per url, state, viewport,
   * engine and rule id, sorted by them. Optional: omitted when every engine finished, and in older
   * results.
   */
  incompletePages: z
    .array(IncompletePageSchema)
    .refine((list) => new Set(list.map(incompletePageKey)).size === list.length, {
      message: 'duplicate incomplete page',
    })
    .optional(),
  /**
   * Recorded flows the run replayed (ADR 0035): per flow and viewport, the steps run, where it
   * stopped and the state of each `scan` step. Findings at a `scan` step carry the page state
   * `<flow id>/<state label>`. Optional: omitted when no flow was named, and in older results.
   */
  flows: z.array(FlowRunSchema).optional(),
});
export type ScanResult = z.infer<typeof ScanResultSchema>;

/** Counts findings by tier, engine and SC. Pass `resolved` to also count resolved findings. */
export function summarize(
  findings: readonly Finding[],
  resolved?: readonly ResolvedFinding[],
): ScanSummary {
  const byTier: Record<Tier, number> = { violation: 0, likely: 0, 'needs-review': 0 };
  const byEngine: Record<string, number> = {};
  const bySc: Record<string, number> = {};
  for (const f of findings) {
    byTier[f.tier]++;
    byEngine[f.engine] = (byEngine[f.engine] ?? 0) + 1;
    for (const sc of f.wcag) bySc[sc] = (bySc[sc] ?? 0) + 1;
  }
  return {
    total: findings.length,
    byTier,
    byEngine,
    bySc,
    ...(resolved ? { resolved: resolved.length } : {}),
  };
}
