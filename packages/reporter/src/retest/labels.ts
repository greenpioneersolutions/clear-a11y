import {
  FIXED_STATUSES,
  RETEST_STATUSES,
  type RetestStatus,
  type RetestSummary,
} from '@clear-a11y/core';

/** Short label per retest status, for every report format. */
export const RETEST_LABEL: Record<RetestStatus, string> = {
  resolved: 'Resolved',
  'resolved-differently': 'Resolved differently',
  'still-open': 'Still open',
  changed: 'Changed',
  'element-removed': 'Element removed',
  'not-verifiable': 'Not verifiable',
};

/** What each status means, in one sentence. */
export const RETEST_MEANING: Record<RetestStatus, string> = {
  resolved: 'The rule no longer fires and the checks for the recommended fix pass.',
  'resolved-differently':
    'The issue is gone, but not in the way the report recommended. Counts as fixed.',
  'still-open': 'The same issue is still there.',
  changed: 'The original issue is gone, but a different issue now exists on that element.',
  'element-removed': 'The element can no longer be found. Confirm it was removed on purpose.',
  'not-verifiable':
    'It could not be re-checked automatically (page, state or engine unavailable, or a manual finding). Check it by hand.',
};

/** A text mark per status: check marks for fixed, a cross for open, a question mark for a person. */
export const RETEST_MARK: Record<RetestStatus, string> = {
  resolved: '✓',
  'resolved-differently': '✓',
  'still-open': '✗',
  changed: '△',
  'element-removed': '?',
  'not-verifiable': '?',
};

/** Statuses in report order: what is fixed first, then what needs work, then what needs a person. */
export const RETEST_ORDER: readonly RetestStatus[] = RETEST_STATUSES;

/** "5 of 9 previous findings are fixed (resolved or resolved differently)." */
export function retestHeadline(retest: RetestSummary): string {
  const fixed = FIXED_STATUSES.reduce((n, s) => n + (retest.counts[s] ?? 0), 0);
  const total = retest.items.length;
  return `${fixed} of ${total} previous finding${total === 1 ? '' : 's'} ${fixed === 1 ? 'is' : 'are'} fixed.`;
}

/** "report.json (scanned 2026-12-01T10:00:00Z by Clear A11Y 0.1.0)". */
export function previousLabel(retest: RetestSummary): string {
  const p = retest.previous;
  return `${p.file} (scanned ${p.startedAt} by Clear A11Y ${p.tool.version})`;
}
