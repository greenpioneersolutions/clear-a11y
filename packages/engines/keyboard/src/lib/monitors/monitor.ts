import type { OverlayTrace, TraceStep } from './trace.js';

/** What a monitor reports: the step (0-based) where the property broke, plus its own details. */
export interface Violation {
  step: number;
}

/** A monitor's answer to one step. */
export interface Transition<S, V extends Violation> {
  state: S;
  /** Set when this step broke the property. */
  violation?: V;
}

/**
 * A trace-property monitor (#196): a small state machine over one trace that reports where one
 * focus property broke, such as "focus moves into a dialog when it opens". Pure: it reads only
 * the trace, never the page.
 */
export interface Monitor<S, V extends Violation> {
  /** The rule whose property this monitor checks, e.g. `keyboard/focus-not-returned`. */
  readonly rule: string;
  /** The state before the first step. */
  start(trace: OverlayTrace): S;
  /** Reads one step. */
  next(state: S, step: TraceStep, index: number, trace: OverlayTrace): Transition<S, V>;
  /** After the last step: a violation only the end of the trace shows, or null. */
  end?(state: S, trace: OverlayTrace): V | null;
}

/**
 * Pure: runs a monitor over a trace and returns the first violation, or null. One per trace,
 * never one per step: the engine reports each property at most once per overlay opening.
 */
export function check<S, V extends Violation>(
  monitor: Monitor<S, V>,
  trace: OverlayTrace,
): V | null {
  let state = monitor.start(trace);
  for (let i = 0; i < trace.steps.length; i++) {
    const t = monitor.next(state, trace.steps[i] as TraceStep, i, trace);
    if (t.violation) return t.violation;
    state = t.state;
  }
  return monitor.end?.(state, trace) ?? null;
}
