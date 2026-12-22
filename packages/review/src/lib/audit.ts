import { FindingSchema, getSuccessCriterion, type Finding } from '@clear-a11y/core';
import { z } from 'zod';
import { orderFindings } from './queue.js';
import { auditSample, AuditSampleSchema, samplePageOrder } from './sample.js';
import { ReviewRunSchema, VerdictSchema, type ReviewSession } from './schema.js';
import { inScope, sessionStats } from './session.js';
import { PageTitleRowSchema } from './titles.js';

export const AUDIT_FORMAT = 'clear-a11y-audit' as const;

const AuditItemSchema = z.object({ finding: FindingSchema, verdict: VerdictSchema.optional() });
export type AuditItem = z.infer<typeof AuditItemSchema>;

export const AuditCriterionSchema = z.object({
  sc: z.string(),
  title: z.string(),
  level: z.string(),
  /** Confirmed findings plus manual issues for this criterion. */
  issues: z.number().int(),
  confirmed: z.number().int(),
  manual: z.number().int(),
  rejected: z.number().int(),
});
export type AuditCriterion = z.infer<typeof AuditCriterionSchema>;

/** The audit report a tester hands to a product team (audit.json; audit.html is rendered from it). */
export const AuditReportSchema = z.object({
  format: z.literal(AUDIT_FORMAT),
  version: z.literal(1),
  generatedAt: z.string(),
  tool: z.object({ name: z.string(), version: z.string() }),
  session: z.object({
    id: z.string(),
    tester: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    totalTimeMs: z.number(),
    itemTimeMs: z.number(),
    averageItemMs: z.number(),
    runs: z.array(ReviewRunSchema),
  }),
  source: z.object({
    report: z.string(),
    tool: z.object({ name: z.string(), version: z.string() }),
    scannedAt: z.string(),
    targets: z.array(z.string()),
  }),
  scope: z.object({ pages: z.array(z.string()) }),
  summary: z.object({
    inScope: z.number().int(),
    /** Confirmed findings plus manual issues. */
    issues: z.number().int(),
    confirmed: z.number().int(),
    manual: z.number().int(),
    rejected: z.number().int(),
    skipped: z.number().int(),
    notReviewed: z.number().int(),
    /**
     * Decisions carried from an earlier review session because nothing they depend on changed
     * (#178). They are also counted in `confirmed`, `rejected` or `skipped`. Optional: audit files
     * from before #178 have none.
     */
    carried: z.number().int().optional(),
  }),
  /** The earlier review sessions verdicts were carried from, newest first (#178). */
  carriedFrom: z
    .array(z.object({ id: z.string(), tester: z.string(), createdAt: z.string() }))
    .optional(),
  /** Success criteria a tester made at least one decision on (or logged an issue for). */
  criteria: z.array(AuditCriterionSchema),
  confirmed: z.array(AuditItemSchema),
  manual: z.array(FindingSchema),
  rejected: z.array(AuditItemSchema),
  skipped: z.array(AuditItemSchema),
  notReviewed: z.array(AuditItemSchema),
  /**
   * Every scanned page's title next to its main heading (2.4.2, #203), as the scan read it or as
   * the live page showed it during review. Optional: sessions from before it have none.
   */
  titles: z.array(PageTitleRowSchema).optional(),
  /**
   * The WCAG-EM page sample the review walked (#183 item 4): each sampled page with its template,
   * why it is in the sample, what was decided on it and whether the tester marked it reviewed, and
   * how much of the sample and its templates that covers. Optional: reviews without a sample.
   */
  sample: AuditSampleSchema.optional(),
});
export type AuditReport = z.infer<typeof AuditReportSchema>;

function compareSc(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function buildAuditReport(
  session: ReviewSession,
  tool: { name: string; version: string },
  now = new Date(),
): AuditReport {
  const stats = sessionStats(session);
  const items = orderFindings(inScope(session), samplePageOrder(session)).map((finding) => {
    const verdict = session.verdicts[finding.id];
    return verdict ? { finding, verdict } : { finding };
  });
  const by = (v: string) => items.filter((i) => i.verdict?.verdict === v);
  const confirmed = by('confirmed');
  const rejected = by('rejected');
  const skipped = by('skipped');
  const notReviewed = items.filter((i) => !i.verdict);

  const rows = new Map<string, AuditCriterion>();
  const row = (sc: string): AuditCriterion => {
    let r = rows.get(sc);
    if (!r) {
      const c = getSuccessCriterion(sc);
      r = {
        sc,
        title: c?.title ?? 'Unknown criterion',
        level: c?.level ?? '',
        issues: 0,
        confirmed: 0,
        manual: 0,
        rejected: 0,
      };
      rows.set(sc, r);
    }
    return r;
  };
  for (const i of confirmed) for (const sc of i.finding.wcag) row(sc).confirmed++;
  for (const i of rejected) for (const sc of i.finding.wcag) row(sc).rejected++;
  for (const f of session.manual) for (const sc of f.wcag) row(sc).manual++;
  for (const r of rows.values()) r.issues = r.confirmed + r.manual;

  return AuditReportSchema.parse({
    format: AUDIT_FORMAT,
    version: 1,
    generatedAt: now.toISOString(),
    tool,
    session: {
      id: session.id,
      tester: session.tester,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      totalTimeMs: stats.totalTimeMs,
      itemTimeMs: stats.itemTimeMs,
      averageItemMs: stats.averageItemMs,
      runs: session.runs,
    },
    source: session.source,
    scope: session.scope,
    summary: {
      inScope: stats.inScope,
      issues: confirmed.length + session.manual.length,
      confirmed: confirmed.length,
      manual: session.manual.length,
      rejected: rejected.length,
      skipped: skipped.length,
      notReviewed: notReviewed.length,
      carried: stats.carried,
    },
    ...(stats.carried && session.carry?.sessions.length
      ? { carriedFrom: session.carry.sessions }
      : {}),
    criteria: [...rows.values()].sort((a, b) => compareSc(a.sc, b.sc)),
    confirmed,
    manual: session.manual,
    rejected,
    skipped,
    notReviewed,
    ...(session.titles?.length ? { titles: session.titles } : {}),
    ...(session.sample ? { sample: auditSample(session) } : {}),
  });
}

/** Findings of an audit grouped by page URL, pages in first-seen order. */
export function byPage<T extends { page: Finding['page'] }>(list: readonly T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const f of list) map.set(f.page.url, [...(map.get(f.page.url) ?? []), f]);
  return [...map.entries()];
}
