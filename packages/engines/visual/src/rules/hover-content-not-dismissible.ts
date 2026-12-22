import type { RuleMeta, Tier } from '@clear-a11y/core';

export const hoverContentNotDismissibleRule: RuleMeta = {
  id: 'visual/hover-content-not-dismissible',
  engine: 'engine-visual',
  wcag: ['1.4.13'],
  tier: 'violation',
  title: 'Hover or focus content cannot be dismissed',
  description:
    'Content that appears on hover or focus (a tooltip or popup) covers other content, and pressing Escape does not hide it while the pointer or focus stays put. People who magnify the screen cannot see what it covers without moving away and losing their place.',
  fix: 'Close the popup when Escape is pressed (a keydown listener on document), without requiring the pointer or focus to move.',
};

export interface HoverDismissInput {
  /** The popup covers other text or controls. */
  obscures: boolean;
  /** The popup communicates an input error (exempt). */
  isError: boolean;
  /** Still visible after Escape, with pointer/focus unchanged. */
  visibleAfterEscape: boolean;
}

/**
 * Pure analysis for visual/hover-content-not-dismissible. SC 1.4.13 only requires dismissal when
 * the content obscures or replaces other content and is not an input error.
 */
export function detectHoverContentNotDismissible(input: HoverDismissInput): boolean {
  return input.obscures && !input.isError && input.visibleAfterEscape;
}

export interface DismissFacts extends HoverDismissInput {
  /**
   * What a capture of the covered area (the content hidden for a moment) showed: true when text
   * or a control is drawn there (`coverConfirmed`), false when it is empty, undefined when the
   * capture could not be taken.
   */
  coverOnScreen: boolean | undefined;
}

/**
 * Pure tier for visual/hover-content-not-dismissible (#211 item 4): `violation` when the covered
 * content is confirmed on screen (or the capture could not be taken, as before), `likely` when
 * the hit test said it covers something but the capture shows nothing there. Undefined when the
 * content closes on Escape, covers nothing, or reports an input error.
 */
export function classifyDismissible(f: DismissFacts): Tier | undefined {
  if (!detectHoverContentNotDismissible(f)) return undefined;
  return f.coverOnScreen === false ? 'likely' : 'violation';
}
