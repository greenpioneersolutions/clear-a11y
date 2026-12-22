import type { RuleMeta } from '@clear-a11y/core';

export const reflowVerticalTextRule: RuleMeta = {
  id: 'visual/reflow-vertical-text',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'violation',
  title: 'Vertical text scrolls in two directions at 320 × 256 CSS px',
  description:
    'Text written in vertical lines (writing-mode: vertical-rl or vertical-lr, as in Japanese, Chinese or Mongolian) has to reflow to a height of 256 CSS px, not a width of 320: its lines wrap at the bottom of the screen and the page scrolls sideways only. Here an element is taller than the screen, so people who zoom in have to scroll down as well as sideways to read every line.',
  fix: 'Let vertical text wrap at the height of the screen: replace fixed heights with max-height: 100% or relative units (block-size and inline-size follow the writing mode), let flex and grid items wrap, and size images with max-height: 100%.',
};

export interface ReflowVerticalTextInput {
  /** The page's principal writing mode at the reflow viewport. */
  writingMode: 'horizontal' | 'vertical';
  /** `document.documentElement.clientHeight` at the reflow viewport. */
  viewportHeight: number;
  /** Largest scrollHeight of html and body. */
  scrollHeight: number;
  /** Elements whose bottom edge passes the viewport, with their SC 1.4.10 classification. */
  culprits: { kind: 'content' | 'exempt' | 'media' | 'vertical' }[];
}

/** True when the page scrolls vertically by more than 1px. */
export function hasVerticalScroll(
  input: Pick<ReflowVerticalTextInput, 'viewportHeight' | 'scrollHeight'>,
): boolean {
  return input.scrollHeight > input.viewportHeight + 1;
}

/**
 * Pure analysis for a vertical page: its text is in vertical lines, it scrolls downwards at
 * 320 × 256 CSS px, and at least one culprit is ordinary content (not a data table, code block or
 * other two-dimensional content the SC exempts, and not media, which goes to needs-review).
 * Sideways scrolling is the reading direction of a vertical page and is not counted.
 */
export function detectReflowVerticalText(input: ReflowVerticalTextInput): boolean {
  return (
    input.writingMode === 'vertical' &&
    hasVerticalScroll(input) &&
    input.culprits.some((c) => c.kind === 'content')
  );
}

/**
 * Asked when a block of vertical text inside a horizontal page makes the page scroll sideways at
 * 320 CSS px: the block's own lines may fit the height (so it reads in one direction), while the
 * rest of the page scrolls down.
 */
export const REFLOW_VERTICAL_BLOCK_QUESTION =
  'At 320 CSS px wide this block of vertical text is wider than the screen, so the page scrolls sideways as well as down. Vertical text is read by scrolling sideways, so this may be expected. Can people read the block and the rest of the page without having to scroll in both directions for the same content?';
