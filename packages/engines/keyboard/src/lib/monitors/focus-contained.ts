import type { Monitor, Violation } from './monitor.js';

/** A Tab or Shift+Tab press took focus out of the open overlay. */
export interface FocusContainedViolation extends Violation {
  key: 'Tab' | 'Shift+Tab';
  /** Presses of the run, counted from where focus was put inside, up to and including this one. */
  presses: number;
  /** The element outside the overlay that focus landed on. */
  selector: string | null;
}

/** The run of Tab presses being read: null when focus is not known to be inside. */
type State = { presses: number } | null;

/**
 * keyboard/overlay-focus-not-contained: while an overlay is open, Tab and Shift+Tab keep focus
 * inside it. A run starts at a step other than Tab or Shift+Tab (the opening, or the engine
 * putting focus inside) that finds focus inside the overlay, and goes on through the Tab and
 * Shift+Tab presses after it; any other step ends it (and may start the next one). Once a run
 * ended, presses are not read until the next run starts.
 *
 * In a run:
 * - a press that finds the overlay closed, or doesn't say it is open, ends the run: the overlay
 *   closed by itself, so there is nothing to keep focus in;
 * - a press that lands on an element outside the open overlay breaks the property;
 * - a press that lands on nothing (`none`) does not: Chromium lets Tab leave a native modal
 *   dialog to the address bar, and the next press comes back inside.
 */
export const focusContained: Monitor<State, FocusContainedViolation> = {
  rule: 'keyboard/overlay-focus-not-contained',
  start: () => null,
  next(run, step, index) {
    if (step.action !== 'Tab' && step.action !== 'Shift+Tab')
      return { state: step.place === 'inside' && step.open !== false ? { presses: 0 } : null };
    if (!run) return { state: null };
    const presses = run.presses + 1;
    if (step.open !== true) return { state: null };
    if (step.place === 'outside')
      return {
        state: null,
        violation: { step: index, key: step.action, presses, selector: step.selector ?? null },
      };
    return { state: { presses } };
  },
};
