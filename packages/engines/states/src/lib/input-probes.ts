/**
 * Budget and state planning for the SC 3.2.2 input probe (`states/context-change-on-input`). Pure,
 * so it unit-tests without a browser.
 */

import type { Candidate } from './classify.js';

/** Controls read per page or opened state, at most. The probe itself stops at `maxInputs`. */
export const INPUT_READ_LIMIT = 100;

/** Controls tried per page to open a state that shows hidden form controls, at most. */
export const MAX_INPUT_OPENERS = 6;

/** Candidate kinds clicked to open a state (hover and focus tooltips hold no form controls). */
const OPENER_REASONS = new Set<Candidate['reason']>(['toggle', 'summary', 'tab', 'button']);

/**
 * The controls to try, in order, to open states that may show the page's hidden form controls
 * (a dialog, a collapsed panel, another tab). Controls whose `aria-controls`, `popovertarget` or
 * `<details>` holds a hidden form control (`linked`) come first; then other toggles, summaries,
 * tabs and buttons (a button that opens a dialog by script names nothing). At most `max`. Pure.
 */
export function pickStateOpeners(
  candidates: readonly Candidate[],
  linked: readonly boolean[],
  max: number,
): Candidate[] {
  const usable = candidates
    .map((c, i) => ({ c, linked: linked[i] === true }))
    .filter(({ c }) => OPENER_REASONS.has(c.reason));
  return [...usable.filter((x) => x.linked), ...usable.filter((x) => !x.linked)]
    .slice(0, max)
    .map((x) => x.c);
}

/** Why the probe stopped before every control was changed. */
export type InputStop = 'time-budget' | 'cap';

/**
 * Whether the probe may change one more control: null to go on, or why it stops. The input time
 * budget (`inputBudgetMs`, shared by the default page and the states it opens) is checked before
 * the count cap (`maxInputs`), so a page that ran out of time says so. Pure.
 */
export function inputStop(
  now: number,
  deadline: number,
  probed: number,
  max: number,
): InputStop | null {
  if (now > deadline) return 'time-budget';
  if (probed >= max) return 'cap';
  return null;
}

/** What the page showed right after the probe focused a control, before it changed anything. */
export interface AfterFocus {
  /** The control (or the element the probe focuses for it) received focus. */
  gotFocus: boolean;
  /** Focus is still on the control, inside it, or in its own popup or radio group. */
  focusKept: boolean;
  /** Another element on the page that has focus now, or null (focus went back to the page). */
  focusMovedTo: string | null;
}

/** Why a control is skipped before it is changed. */
export type FocusSkip = 'page-changed' | 'focus-moved' | 'focus-lost';

/**
 * Whether to skip a control because of what focusing it did, before any value changed. A focus
 * handler that moves focus to another element (`focus-moved`), takes it away (`focus-lost`, F55)
 * or loads the page (`page-changed`: the recorder is gone) changes the context on focus: that is
 * SC 3.2.1, reported by engine-keyboard. The keys the probe would press then go somewhere else, so
 * the value never really changes and whatever happens next can't be blamed on input (SC 3.2.2).
 * A control that never took focus (a custom control nothing in which is focusable, changed with a
 * click) is still probed. Submits, windows and modals that focusing caused are not a reason to
 * skip: the probe clears them before the change, so only what the change does is recorded. Pure.
 */
export function skipAfterFocus(seen: AfterFocus | null): FocusSkip | null {
  if (!seen) return 'page-changed';
  if (!seen.gotFocus || seen.focusKept) return null;
  return seen.focusMovedTo !== null ? 'focus-moved' : 'focus-lost';
}
