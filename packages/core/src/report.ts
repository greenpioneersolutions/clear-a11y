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

/** Why an engine stopped early on a page view. An enum so later reasons can be added. */
export const INCOMPLETE_PAGE_REASONS = ['time-budget'] as const;
export const IncompletePageReasonSchema = z.enum(INCOMPLETE_PAGE_REASONS);
export type IncompletePageReason = z.infer<typeof IncompletePageReasonSchema>;

/**
 * One page view (url, state, viewport) where an engine stopped before it finished its work:
 * `time-budget` when its per-page time budget ran out (ADR 0026). A record of work not done, not
 * an error: it adds no finding and changes no exit code.
 */
export const IncompletePageSchema = z.object({
  url: z.string(),
  state: z.string(),
  viewport: z.string(),
  engine: z.string(),
  reason: IncompletePageReasonSchema,
});
export type IncompletePage = z.infer<typeof IncompletePageSchema>;

const INCOMPLETE_PAGE_KEYS = ['url', 'state', 'viewport', 'engine'] as const;

/** The identity of an `incompletePages` entry: its url, state, viewport and engine. */
export const incompletePageKey = (p: IncompletePage): string =>
  JSON.stringify(INCOMPLETE_PAGE_KEYS.map((k) => p[k]));

function compareIncompletePages(a: IncompletePage, b: IncompletePage): number {
  for (const k of INCOMPLETE_PAGE_KEYS) {
    if (a[k] < b[k]) return -1;
    if (a[k] > b[k]) return 1;
  }
  return 0;
}

/**
 * Page views engines reported as cut short (`ScanResult.incompletePages`, ADR 0026): one entry per
 * url, state, viewport and engine (the first one wins), sorted by them. Every assembler of a
 * ScanResult dedupes with this, so the schema's no-duplicates check holds.
 */
export function orderIncompletePages(entries: Iterable<IncompletePage>): IncompletePage[] {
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
   * `needs-review` findings dropped because a deterministic engine verified a pass for the same
   * element and success criterion (ADR 0003). Optional: older results and scans with no pass
   * records omit it.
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
   * Opt-in rule families (`ai`, `pdf`, `persona`) that were on but did not finish on every page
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
   * Page views where an engine ran out of its per-page time budget (`states.budgetMs`,
   * `widgets.budgetMs`, `at.budgetMs`, or engine-visual's implicit budget derived from
   * `timeoutMs`) and skipped some of its work. Run analytics makes such a run `partial` and
   * leaves these page views out of its page hashes, so findings missing there never count as fixed
   * (ADR 0026). Count caps (`maxPerKind`, `maxStates`, ...) are not listed. Not an error: no
   * finding, no exit code. At most one entry per url, state, viewport and engine, sorted by them.
   * Optional: omitted when no engine was cut short, and in older results.
   */
  incompletePages: z
    .array(IncompletePageSchema)
    .refine((list) => new Set(list.map(incompletePageKey)).size === list.length, {
      message: 'duplicate incomplete page',
    })
    .optional(),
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
