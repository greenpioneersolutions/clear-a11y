import {
  leadingBlockLength,
  MAX_GAP_CHARS,
  type LeadingStopFacts,
} from '../rules/skip-link-missing.js';

/**
 * Controls that may sit between a toggle that hides the navigation block (SCR28) and the block
 * itself: ACT rule 3e12e1 Passed Example 3 puts a "Toggle extra content" button between its
 * "Toggle table of content" link and the menu.
 */
export const MAX_STOPS_BETWEEN_TOGGLE_AND_BLOCK = 2;

/**
 * The block of navigation stops a toggle at Tab stop `toggle` may hide: where it starts in
 * `facts` and how many stops it has (`leadingBlockLength`), or null when there is none.
 *
 * The block starts at the stop right after the toggle when that stop begins one. Otherwise up to
 * `MAX_STOPS_BETWEEN_TOGGLE_AND_BLOCK` other controls (buttons or fields outside navigation
 * markup, such as a second toggle for unrelated content) are stepped over, as long as each of
 * them and the block's first stop sit right after the stop before them, with no more than
 * `MAX_GAP_CHARS` of visible text in between. Content between them means the controls are not
 * the page's header, so nothing is stepped over then.
 *
 * Which block this is only decides what the engine checks after pressing the toggle: the pass
 * still needs every stop of the block to leave the Tab order (`blockCollapsed`).
 */
export function toggledBlock(
  facts: readonly LeadingStopFacts[],
  toggle: number,
): { start: number; length: number } | null {
  const last = Math.min(facts.length - 1, toggle + 1 + MAX_STOPS_BETWEEN_TOGGLE_AND_BLOCK);
  for (let start = toggle + 1; start <= last; start++) {
    const stop = facts[start] as LeadingStopFacts;
    // Past the stop right after the toggle, every stop must follow the one before it closely.
    if (start > toggle + 1 && !closeAfterPrevious(stop)) return null;
    const length = leadingBlockLength(facts.slice(start));
    if (length > 0) return { start, length };
    // A control that starts no block is stepped over only when it sits close after the toggle.
    if (!closeAfterPrevious(stop)) return null;
  }
  return null;
}

/** No more than `MAX_GAP_CHARS` of visible text between this stop and the one before it. */
function closeAfterPrevious(stop: LeadingStopFacts): boolean {
  return stop.gapChars !== null && stop.gapChars <= MAX_GAP_CHARS;
}
