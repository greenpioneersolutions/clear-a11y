import type { RuleMeta } from '@clear-a11y/core';
import {
  classifyNewClips,
  type ClassifiedClip,
  type ClipMeasure,
  type NewClipOptions,
} from '../lib/clipping.js';
import { newOverlaps, type TextBox } from '../lib/geometry.js';

export const textSpacingClippedRule: RuleMeta = {
  id: 'visual/text-spacing-clipped',
  engine: 'engine-visual',
  wcag: ['1.4.12'],
  tier: 'violation',
  title: 'Text clipped under text-spacing overrides',
  description:
    'With the WCAG text-spacing settings applied (line height 1.5, letter spacing 0.12em, word spacing 0.16em, paragraph spacing 2em), text is cut off or overlaps other text. People with dyslexia or low vision who use a spacing stylesheet or extension lose content.',
  fix: 'Do not give text containers a fixed height or width with overflow: hidden. Use min-height, let boxes grow, and size in em so they follow the text.',
};

/** Asked when text is cut at a clean edge (an ellipsis, or a box exactly one line tall). */
export const TEXT_SPACING_TRUNCATED_QUESTION =
  'With WCAG text spacing applied this text is shortened to fit its box (it ends in an ellipsis or shows only its first line). Can people still get the full text another way, such as a link to it, the same text elsewhere on the page, or a control that expands it?';

export interface TextSpacingResult {
  clipped: ClassifiedClip[];
  overlaps: { a: TextBox; b: TextBox }[];
}

/**
 * Pure analysis for visual/text-spacing-clipped: compares the baseline layout with the layout
 * after the spacing overrides. It uses the clipping decision shared with text resize and reflow
 * (`classifyNewClips`): text cut off mid-line is a `violation`; text truncated at a clean edge (an
 * ellipsis on one `nowrap` line, or a box one line tall that still shows that whole line) is
 * `needs-review`. New overlap between text boxes is `likely` (overlap can be harmless when the text
 * stays readable).
 *
 * Pass `renderedBefore` (the baseline's `renderedTextIds()`) to also count boxes that only start
 * clipping once the spacing is applied.
 */
export function detectTextSpacingClipped(
  before: { clips: readonly ClipMeasure[]; boxes: readonly TextBox[] },
  after: { clips: readonly ClipMeasure[]; boxes: readonly TextBox[] },
  options: Pick<NewClipOptions, 'renderedBefore'> = {},
): TextSpacingResult {
  return {
    // The spaced line is taller than before, so a one-line box must still show it whole.
    clipped: classifyNewClips(before.clips, after.clips, {
      ...options,
      cutTier: 'violation',
      wholeLine: true,
    }),
    overlaps: newOverlaps(before.boxes, after.boxes),
  };
}
