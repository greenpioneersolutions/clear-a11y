import { FindingSchema, type Finding } from '@clear-a11y/core';
import { z } from 'zod';

/**
 * The part of a guided-review export that retest reads: the issues a tester logged by hand
 * (`manual`). Everything else in the file (verdicts, timings, the tester's name) is ignored, and
 * unknown fields are allowed, so newer export versions keep working.
 */
export const ReviewExportSchema = z.looseObject({
  format: z.string().optional(),
  manual: z.array(FindingSchema).default([]),
});

/** Manual findings from a guided-review export (JSON text). Throws with a readable message. */
export function parseReviewExport(text: string): Finding[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The review export is not valid JSON.');
  }
  const parsed = ReviewExportSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      `The review export does not look like a guided-review session: ${parsed.error.issues[0]?.message ?? 'invalid'}.`,
    );
  return parsed.data.manual;
}
