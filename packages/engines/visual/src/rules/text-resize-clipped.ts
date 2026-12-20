import type { RuleMeta, Tier } from '@clear-a11y/core';
import {
  isCleanTruncation,
  newlyClipped,
  type ClipMeasure,
  type NewClip,
  type NewClipOptions,
} from '../lib/clipping.js';

export const textResizeClippedRule: RuleMeta = {
  id: 'visual/text-resize-clipped',
  engine: 'engine-visual',
  wcag: ['1.4.4'],
  tier: 'violation',
  title: 'Text clipped at 200% text size',
  description:
    'When text is enlarged to 200% (browser zoom, or larger text settings), part of it is cut off by a box with a fixed size and overflow: hidden. People with low vision who enlarge text lose that content.',
  fix: 'Let boxes grow with their text: use min-height instead of height, avoid fixed widths on text containers, and do not combine fixed sizes with overflow: hidden. Size boxes in em or rem when they must be fixed.',
};

export type ResizeMode = 'zoom' | 'text-only';

/** Asked when text is cut at a clean edge (an ellipsis, or a box exactly one line tall). */
export const TEXT_RESIZE_TRUNCATED_QUESTION =
  'At 200% text size this text is shortened to fit its box (it ends in an ellipsis or shows only its first line). Can people still get the full text another way, such as a link to it, the same text elsewhere on the page, or a control that expands it?';

/**
 * Pure analysis for visual/text-resize-clipped: elements that hide more text after resizing.
 * Text cut off mid-line at the zoom-equivalent layout (narrower viewport, the way browser zoom
 * lays out) is `violation`; text-only resize (font sizes doubled by the engine) is `likely`,
 * because the engine's own inline styles can break layouts that browser zoom would not.
 * Text truncated at a clean edge is `needs-review` in either mode: W3C ACT rule 59br37 passes it,
 * and it only loses content when the full text isn't available another way.
 *
 * Pass `renderedBefore` (the baseline's `renderedTextIds()`) to also count boxes that only start
 * clipping in the resized layout, such as a fixed height with `overflow: hidden` set in a media
 * query (ACT 59br37 Failed Example 3).
 */
export function detectTextResizeClipped(
  before: readonly ClipMeasure[],
  after: readonly ClipMeasure[],
  mode: ResizeMode,
  options: Pick<NewClipOptions, 'renderedBefore'> = {},
): (NewClip & { tier: Tier; truncated: boolean })[] {
  return newlyClipped(before, after, options).map((c) => {
    const truncated = isCleanTruncation(c);
    const tier: Tier = truncated ? 'needs-review' : mode === 'zoom' ? 'violation' : 'likely';
    return { ...c, tier, truncated };
  });
}
