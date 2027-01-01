import type { Monitor, Violation } from './monitor.js';

/** Focus was left outside an overlay that should have taken it. */
export interface FocusMovedInViolation extends Violation {
  /** The element focus was left on after the overlay opened; null for the page body. */
  focus: string | null;
}

type State =
  | { phase: 'first' }
  | { phase: 'done' }
  /** Focus was left behind; the next step can still show the SCR26 pattern. */
  | { phase: 'pending'; violation: FocusMovedInViolation };

/**
 * keyboard/overlay-focus-not-moved: when an overlay that takes focus opens (`takesFocus`: a dialog,
 * or a panel found by what it does), focus is on it or inside it. Reads the `open` step, which
 * must be the first.
 *
 * One exception, for panels found by what they do only: a panel placed right after its trigger
 * (`besideTrigger`) whose first control is the next Tab stop keeps a meaningful order without
 * moving focus (technique SCR26; failure F85 is content placed away from its trigger). That shows
 * as a Tab press right after the `open` step that lands inside. Declared dialogs are still
 * reported, because the dialog pattern moves focus in.
 */
export const focusMovedIn: Monitor<State, FocusMovedInViolation> = {
  rule: 'keyboard/overlay-focus-not-moved',
  start: () => ({ phase: 'first' }),
  next(state, step, index, trace) {
    if (state.phase === 'done') return { state };
    if (state.phase === 'pending') {
      if (step.action === 'Tab' && step.place === 'inside') return { state: { phase: 'done' } };
      return { state, violation: state.violation };
    }
    // The first step: the overlay opening.
    if (
      step.action !== 'open' ||
      !trace.takesFocus ||
      step.open === false ||
      step.place === undefined ||
      step.place === 'inside'
    )
      return { state: { phase: 'done' } };
    const violation = { step: index, focus: step.selector ?? null };
    if (trace.detected && trace.besideTrigger) return { state: { phase: 'pending', violation } };
    return { state: { phase: 'done' }, violation };
  },
  end: (state) => (state.phase === 'pending' ? state.violation : null),
};
