/**
 * Keyboard traces (#196): what the engine did to one overlay, one step at a time, and what it
 * read in the page after each step. Monitors (`./monitor.ts`) read a trace and report the steps
 * where a focus property broke. The browser code records the trace; everything that decides
 * whether something is wrong reads only the trace, so it unit-tests without a browser.
 *
 * A trace covers one opening of one overlay: it starts with the `open` step and ends when the
 * engine stops working on that opening (a reload to open it again starts a new trace).
 */

/** Keys the engine presses. */
export type TraceKey = 'Tab' | 'Shift+Tab' | 'Escape' | 'Enter';

/**
 * What came before a step was read:
 * - `open`: the overlay opened (the engine pressed its trigger, or the state explorer opened it).
 * - a key press.
 * - `focus`: the engine moved focus by script (`element.focus()`), which no user does. It ends a
 *   run of key presses: focus after it says nothing about where the keys took it.
 */
export type TraceAction = 'open' | 'focus' | TraceKey;

/**
 * Where focus is, seen from the overlay: on the overlay or inside it, on an element of the page
 * outside it, or on nothing (the page body, or the browser's own UI).
 */
export type FocusPlace = 'inside' | 'outside' | 'none';

/**
 * One step. The engine reads only what its checks need, so every fact is optional: a fact left
 * out was not read, and monitors never guess it.
 */
export interface TraceStep {
  action: TraceAction;
  /** For `focus`: the element the engine focused. */
  target?: string;
  /** The overlay is open (on the page and visible) after the step. */
  open?: boolean;
  /** Where focus is after the step. */
  place?: FocusPlace;
  /** The focused element after the step; null when nothing is focused. */
  selector?: string | null;
  /** Focus is on the trigger or inside it after the step. */
  onTrigger?: boolean;
  /** The trigger is on the page and visible after the step. */
  triggerAvailable?: boolean;
}

/** One opening of one overlay. */
export interface OverlayTrace {
  /** Selector of the overlay. */
  overlay: string;
  /** Selector of the control that opened it, when known. */
  trigger: string | null;
  /**
   * Opening it should move focus into it: a dialog the state explorer opened, or a panel found by
   * what it does (#132). Menus and popovers are not expected to take focus.
   */
  takesFocus: boolean;
  /** Found by what it does (shown on top of the page after a key press), with no dialog role. */
  detected: boolean;
  /**
   * It sits right after its trigger in the page: the trigger's next element, or inside the same
   * container below `<body>` (technique SCR26). False when not read.
   */
  besideTrigger: boolean;
  steps: TraceStep[];
}

/**
 * Pure: the `open` step from what the engine read right after the overlay opened. Focus is
 * `inside` when it is on the overlay or in it, otherwise `outside` on an element or `none`.
 */
export function openStep(focusInside: boolean, activeSelector: string | null): TraceStep {
  return {
    action: 'open',
    open: true,
    place: focusInside ? 'inside' : activeSelector ? 'outside' : 'none',
    selector: activeSelector,
  };
}
