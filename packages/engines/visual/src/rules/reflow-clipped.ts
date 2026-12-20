import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  isCleanTruncation,
  newlyClipped,
  type ClipMeasure,
  type NewClip,
  type NewClipOptions,
} from '../lib/clipping.js';

export const reflowClippedRule: RuleMeta = {
  id: 'visual/reflow-clipped',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'violation',
  title: 'Text clipped at 320 CSS px',
  description:
    'At a 320 CSS px wide viewport (what a 1280px screen shows at 400% zoom) part of some text is cut off by a box with a fixed size and overflow: hidden. People who zoom in to read lose that content.',
  fix: 'Let boxes grow with their content at narrow widths: use min-height instead of height, max-width: 100% instead of fixed widths, and do not combine fixed sizes with overflow: hidden. Check the styles your media queries add for small screens too.',
};

/** Asked when text is cut at a clean edge (an ellipsis, or a box exactly one line tall). */
export const REFLOW_TRUNCATED_QUESTION =
  'At 320 CSS px wide this text is shortened to fit its box (it ends in an ellipsis or shows only its first line). Can people still get the full text another way, such as a link to it, the same text elsewhere on the page, or a control that expands it?';

export type ReflowClip = NewClip & { tier: Tier; truncated: boolean };

/**
 * Pure analysis for visual/reflow-clipped: boxes that hide more text at 320 CSS px wide than in
 * the page's own layout. Text cut off mid-line is `violation`; text truncated at a clean edge (an
 * ellipsis on one `nowrap` line, or a box one line tall; the W3C ACT 59br37 exceptions) is
 * `needs-review`, because it only loses content when the full text isn't available another way.
 *
 * Pass `renderedBefore` (the baseline's `renderedTextIds()`) so boxes that only start clipping at
 * 320 px, such as a fixed height with `overflow: hidden` set in a narrow-screen media query, count
 * too.
 */
export function detectReflowClipped(
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  options: Pick<NewClipOptions, 'renderedBefore'> = {},
): ReflowClip[] {
  return newlyClipped(before, after, options).map((c) => {
    const truncated = isCleanTruncation(c);
    return { ...c, tier: truncated ? 'needs-review' : 'violation', truncated };
  });
}

/**
 * Splits clipped boxes into those to report under 1.4.10 and those already reported as clipped in
 * a 200% zoom layout (`visual/text-resize-clipped`, SC 1.4.4). A box that is cut off at 640 px is
 * cut off at 320 px too, for the same reason and with the same fix: it is reported once, and the
 * 1.4.4 finding also cites 1.4.10.
 */
export function partitionReported<T extends { after: { selector: string } }>(
  clips: readonly T[],
  reportedSelectors: ReadonlySet<string>,
): { report: T[]; alreadyReported: T[] } {
  const report: T[] = [];
  const alreadyReported: T[] = [];
  for (const c of clips)
    (reportedSelectors.has(c.after.selector) ? alreadyReported : report).push(c);
  return { report, alreadyReported };
}
