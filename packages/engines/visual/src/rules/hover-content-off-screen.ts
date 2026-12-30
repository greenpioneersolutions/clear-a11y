import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { Box } from '../lib/geometry.js';
import { isCutOff, offScreenPart, type ViewportSize } from '../lib/hover-zoom.js';

export const hoverContentOffScreenRule: RuleMeta = {
  id: 'visual/hover-content-off-screen',
  engine: 'engine-visual',
  wcag: ['1.4.13'],
  tier: 'likely',
  title: 'Hover content opens partly off screen when the page is zoomed',
  description:
    'A tooltip or popup that fits at full size opens partly past the edge of the screen, or wider than the screen, when the page is zoomed to 200% or shown 320 CSS px wide. People who zoom in or use a screen magnifier cannot read all of it.',
  fix: 'Let the popup fit the screen it opens on: give it a `max-width` tied to the viewport (for example `max-width: min(22rem, calc(100vw - 2rem))`) instead of a fixed width, let its text wrap, and place it so it opens toward the side with room (or let a positioning library such as Floating UI flip and shift it).',
};

/** What the zoomed pass measured of one trigger's content in one layout. */
export interface HoverContentOffScreenInput {
  /** The content's text, images and controls, in viewport coordinates. */
  ink: Box;
  viewport: ViewportSize;
  /** The axis lines run in: `x` in horizontal writing, `y` in vertical writing. */
  axis: 'x' | 'y';
}

/** Pure analysis for visual/hover-content-off-screen: part of the content is off screen. */
export function detectHoverContentOffScreen(input: HoverContentOffScreenInput): boolean {
  return isCutOff(offScreenPart(input.ink, input.viewport, input.axis));
}

export interface OffScreenFacts {
  /** Part of the content is off screen in the zoomed layout (`detectHoverContentOffScreen`). */
  cutOff: boolean;
  /**
   * The hoverable check's tier in the same layout, with the pointer aimed at the part of the
   * content that is on screen (`classifyHoverable`). Undefined when the content stayed, the
   * content opened only on focus, or the check didn't run.
   */
  hoverable?: Tier;
}

/**
 * Pure tier for visual/hover-content-off-screen. Content partly off screen is `likely`: people
 * can sometimes scroll to the rest. It is a `violation` only when the pointer-path proof (F95)
 * shows, in the same zoomed layout, that moving the pointer onto the content closes it, so the
 * rest can't be brought into view while it is open. Undefined when nothing is off screen.
 */
export function classifyOffScreen(f: OffScreenFacts): Tier | undefined {
  if (!f.cutOff) return undefined;
  return f.hoverable === 'violation' ? 'violation' : 'likely';
}
