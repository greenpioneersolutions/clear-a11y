import { z } from 'zod';
import { OPT_IN_FAMILIES, OptInFamilySchema, RunEventSourceSchema } from './analytics.js';

/**
 * The coverage map (RFC 0002): which page views of a site the local scan index says were checked.
 * `clear-a11y coverage <site>` writes it as `coverage.json`; the reporter renders `coverage.html`
 * from it. Only types live here; the runner computes it (`computeCoverage`).
 *
 * "Covered" means someone ran a full scan of that page view recently. It never means the page
 * view passes WCAG: automated checks cover only part of it.
 */
export const COVERAGE_SCHEMA_VERSION = 1 as const;

/**
 * - `covered`: a scan narrowed at most to some pages (all engines ran) listed the page view as
 *   finished cleanly within the age limit.
 * - `partial`: only scans narrowed to some engines listed it, or the newest scan that touched it
 *   could not finish it (it is in that scan's `incomplete`).
 * - `stale`: covered, but only by scans older than the age limit.
 * - `not-scanned`: no scan in the index lists it.
 *
 * A `not-scanned` page view can also be represented (`representedBy`, #362): a WCAG-EM page sample
 * (`clear-a11y sample`) left its page out, and the sampled page of the same template was scanned at
 * that viewport. It stays `not-scanned`: represented never means tested.
 */
export const COVERAGE_STATUSES = ['covered', 'partial', 'stale', 'not-scanned'] as const;
export const CoverageStatusSchema = z.enum(COVERAGE_STATUSES);
export type CoverageStatus = z.infer<typeof CoverageStatusSchema>;

/** Where the list of pages came from. */
export const COVERAGE_DISCOVERY_METHODS = ['crawl', 'urls', 'index'] as const;
export const CoverageDiscoveryMethodSchema = z.enum(COVERAGE_DISCOVERY_METHODS);
export type CoverageDiscoveryMethod = z.infer<typeof CoverageDiscoveryMethodSchema>;

const count = z.number().int().nonnegative();
const uniqueList = <T extends z.ZodType>(item: T, max?: number) => {
  const list = max === undefined ? z.array(item) : z.array(item).max(max);
  return list.refine((l) => new Set(l).size === l.length, { message: 'duplicate value' });
};

export const CoverageViewSchema = z.strictObject({
  /** The page URL as discovered (or listed). */
  url: z.string().min(1),
  state: z.string().min(1),
  /** Viewport name, as in findings ("desktop", "mobile"). */
  viewport: z.string().min(1),
  status: CoverageStatusSchema,
  /** Entry points of every indexed scan that touched this page view, finished or not. */
  sources: uniqueList(RunEventSourceSchema),
  /** Opt-in families (`ai`, `pdf`, `persona`, `ocr`, `flash`) finished by any scan that listed it as covered. */
  optIn: uniqueList(OptInFamilySchema, OPT_IN_FAMILIES.length),
  /** When the newest scan that touched it finished (ISO 8601). Absent when not scanned. */
  lastScannedAt: z.iso.datetime({ offset: true }).optional(),
  /** That scan's `report.json`, relative to the scan index's folder. Absent when not scanned. */
  report: z.string().min(1).optional(),
  /**
   * Only on a `not-scanned` page view, and only when the map was given a page sample: the URL of
   * the sampled page of the same template (`coveredBy` in `sample.json`) whose page view at this
   * viewport was scanned. The page itself was not scanned; its own content still needs checking.
   */
  representedBy: z.string().min(1).optional(),
});
export type CoverageView = z.infer<typeof CoverageViewSchema>;

export const CoveragePageSchema = z.strictObject({
  url: z.string().min(1),
  /** One entry per viewport and known state, in viewport order, `default` state first. */
  views: z.array(CoverageViewSchema).min(1),
});
export type CoveragePage = z.infer<typeof CoveragePageSchema>;

export const CoverageSummarySchema = z.strictObject({
  pages: count,
  views: count,
  covered: count,
  partial: count,
  stale: count,
  'not-scanned': count,
  /**
   * Of the `not-scanned` page views, those with `representedBy`. Present only when the map was
   * given a page sample. Already counted in `not-scanned`, so the statuses still add up to `views`.
   */
  represented: count.optional(),
});
export type CoverageSummary = z.infer<typeof CoverageSummarySchema>;

export const CoverageReportSchema = z
  .strictObject({
    v: z.literal(COVERAGE_SCHEMA_VERSION),
    /** When the map was computed (ISO 8601). */
    generatedAt: z.iso.datetime({ offset: true }),
    /** The site the user named. */
    site: z.string().min(1),
    /** The scan index that was read, as given. Report paths are relative to its folder. */
    index: z.string().min(1),
    /** Scans older than this many days count as stale. */
    maxAgeDays: z.number().positive(),
    /** Configured viewport names, in order. */
    viewports: z.array(z.string().min(1)).min(1),
    discovery: z.strictObject({
      method: CoverageDiscoveryMethodSchema,
      /** True when discovery stopped at `crawl.maxPages`: the site may have more pages. */
      capped: z.boolean(),
    }),
    /**
     * The page sample (`sample.json` from `clear-a11y sample`) that `representedBy` comes from.
     * Absent when the map was drawn without one.
     */
    sample: z
      .strictObject({
        /** The sample file as the user gave it. */
        file: z.string().min(1),
        /** The sample's seed: the same pages and seed give the same sample. */
        seed: z.string(),
      })
      .optional(),
    summary: CoverageSummarySchema,
    pages: z.array(CoveragePageSchema),
  })
  .superRefine((report, ctx) => {
    report.pages.forEach((page, p) =>
      page.views.forEach((view, v) => {
        if (view.representedBy !== undefined && view.status !== 'not-scanned')
          ctx.addIssue({
            code: 'custom',
            path: ['pages', p, 'views', v, 'representedBy'],
            message: 'only a not-scanned page view can be represented',
          });
      }),
    );
  });
export type CoverageReport = z.infer<typeof CoverageReportSchema>;
