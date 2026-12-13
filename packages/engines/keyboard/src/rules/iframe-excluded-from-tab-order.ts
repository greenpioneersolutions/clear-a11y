import type { RuleMeta } from '@clear-a11y/core';

export const iframeExcludedFromTabOrderRule: RuleMeta = {
  id: 'keyboard/iframe-excluded-from-tab-order',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'violation',
  title: 'Frame with controls taken out of the Tab order',
  description:
    'This iframe has a negative tabindex, which takes everything inside it out of the Tab order, but the page it shows has links, buttons or fields of its own. Keyboard-only, switch and screen reader users who move with Tab can never reach them.',
  fix: 'Remove tabindex="-1" from the iframe (or set it to 0) so Tab can move into the frame. If the frame really has nothing to use, remove the controls from its page or hide the frame instead.',
};

/** What the engine reads about one iframe or frame in the page. */
export interface IframeTabOrderInput {
  /** The frame element's `tabIndex`. */
  tabIndex: number;
  /** The frame, or an ancestor, is inert (the `inert` attribute, or outside an open modal dialog). */
  inert: boolean;
  /** The frame is rendered and larger than 1x1 CSS px (a 1x1 tracking frame shows nothing). */
  visible: boolean;
  /**
   * Visible elements in the frame's own Tab order (enabled, `tabIndex >= 0`, not inert), or null
   * when the frame's document could not be read.
   */
  innerTabbable: number | null;
  /** The focus walk stopped inside this frame, so its content is reachable after all. */
  reachedByWalk: boolean;
}

/**
 * Pure analysis for keyboard/iframe-excluded-from-tab-order (W3C ACT rule akn7bn, SC 2.1.1).
 * `violation` when a visible, non-inert frame with a negative tabindex holds at least one element
 * in its own Tab order: a negative tabindex on the frame takes all of them out of the page's.
 * `unknown` when the frame applies but its document could not be read. Null otherwise.
 */
export function detectIframeExcluded(input: IframeTabOrderInput): 'violation' | 'unknown' | null {
  if (input.tabIndex >= 0 || input.inert || !input.visible || input.reachedByWalk) return null;
  if (input.innerTabbable === null) return 'unknown';
  return input.innerTabbable > 0 ? 'violation' : null;
}
