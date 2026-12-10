import { z } from 'zod';
import {
  OPT_IN_FAMILIES,
  OptInFamilySchema,
  RunEventSourceSchema,
  RunEventTargetTypeSchema,
} from './analytics.js';

/**
 * The local scan index (RFC 0002): one JSON line per saved scan in `.clear-a11y/index.jsonl`, so a
 * project can list what it scanned and which page views are covered. Only types live here; the
 * runner builds an entry from a scan result and the reporter appends and reads the file.
 *
 * An entry holds URLs, states and a report path: the same data the report already holds, on the
 * same machine. It never leaves the machine.
 */
export const SCAN_INDEX_SCHEMA_VERSION = 1 as const;

/** Cap on page views in one entry, across `pages` and `incomplete`. Larger scans set `pagesTruncated`. */
export const SCAN_INDEX_MAX_PAGE_VIEWS = 5000;

/** One page view: a URL (or story, or app screen) in one state at one viewport. */
export const PageViewKeySchema = z.strictObject({
  url: z.string().min(1),
  state: z.string().min(1),
  viewport: z.string().min(1),
});
export type PageViewKey = z.infer<typeof PageViewKeySchema>;

/** How a scan was narrowed, with the same rules as run events (`scanNarrowing`, ADR 0031). */
export const SCAN_INDEX_NARROWINGS = ['engines', 'pages'] as const;
export const ScanIndexNarrowingSchema = z.enum(SCAN_INDEX_NARROWINGS);
export type ScanIndexNarrowing = z.infer<typeof ScanIndexNarrowingSchema>;

const count = z.number().int().nonnegative();
const pageViews = z.array(PageViewKeySchema).max(SCAN_INDEX_MAX_PAGE_VIEWS);

export const ScanIndexEntrySchema = z
  .strictObject({
    v: z.literal(SCAN_INDEX_SCHEMA_VERSION),
    /** The id the entry point already uses (MCP `s-…`, the bridge's folder name), else a new UUID. */
    scanId: z.string().min(1).max(200),
    /** When the scan finished (ISO 8601). */
    finishedAt: z.iso.datetime({ offset: true }),
    /** Which entry point ran the scan: the same values as run events (ADR 0031). */
    source: RunEventSourceSchema,
    /** What was scanned: live pages, a source repo or a native app. */
    target: RunEventTargetTypeSchema,
    /** Path of the scan's `report.json`, relative to the index file's folder, with `/` separators. */
    report: z.string().min(1),
    /** Set when options narrowed the scan (`scanNarrowing`). Absent: nothing narrowed it. */
    narrowed: ScanIndexNarrowingSchema.optional(),
    /** Page views every engine finished cleanly (the `coveredPageKeys` rule). */
    pages: pageViews,
    /** Page views that failed to load, or that an engine failed on or did not finish. */
    incomplete: pageViews.optional(),
    /** More page views than `SCAN_INDEX_MAX_PAGE_VIEWS`: read the report for the rest. */
    pagesTruncated: z.literal(true).optional(),
    /** Opt-in families (`OPT_IN_FAMILIES`) that were on and finished. Each at most once. */
    optIn: z
      .array(OptInFamilySchema)
      .max(OPT_IN_FAMILIES.length)
      .refine((list) => new Set(list).size === list.length, { message: 'duplicate family' }),
    /** Findings by tier. */
    counts: z.strictObject({ violation: count, likely: count, needsReview: count }),
  })
  .refine(
    (entry) => entry.pages.length + (entry.incomplete?.length ?? 0) <= SCAN_INDEX_MAX_PAGE_VIEWS,
    { message: `more than ${SCAN_INDEX_MAX_PAGE_VIEWS} page views`, path: ['pages'] },
  );
export type ScanIndexEntry = z.infer<typeof ScanIndexEntrySchema>;

/** An entry before its report is written: the reporter fills in `report` when it appends it. */
export type ScanIndexEntryDraft = Omit<ScanIndexEntry, 'report'>;
