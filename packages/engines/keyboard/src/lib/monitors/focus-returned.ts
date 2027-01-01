import type { Monitor, Violation } from './monitor.js';
import type { TraceAction } from './trace.js';

/** The overlay closed and focus did not go back to its trigger. */
export interface FocusReturnedViolation extends Violation {
  /** What closed it: Escape, or Enter on a close control. */
  via: TraceAction;
  /** For Enter: the close control the engine had focused (its last `focus` target), else null. */
  control: string | null;
  /** Where focus landed after it closed; null for the page body. */
  selector: string | null;
}

/** The target of the engine's last `focus` step. */
type State = { lastTarget: string | null };

/**
 * keyboard/focus-not-returned: when the overlay closes, focus goes back to the control that opened
 * it. Judged at each step that finds the overlay closed and read the trigger (the engine reads it
 * when it closed the overlay itself). Not judged without a trigger, or when the trigger is gone or
 * hidden, since focus then has nowhere to go back to.
 */
export const focusReturned: Monitor<State, FocusReturnedViolation> = {
  rule: 'keyboard/focus-not-returned',
  start: () => ({ lastTarget: null }),
  next(state, step, index, trace) {
    if (step.action === 'focus') return { state: { lastTarget: step.target ?? null } };
    if (
      trace.trigger !== null &&
      step.open === false &&
      step.triggerAvailable === true &&
      step.onTrigger === false
    )
      return {
        state,
        violation: {
          step: index,
          via: step.action,
          control: step.action === 'Enter' ? state.lastTarget : null,
          selector: step.selector ?? null,
        },
      };
    return { state };
  },
};
