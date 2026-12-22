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
