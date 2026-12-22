import type { RuleMeta } from '@clear-a11y/core';
import { isDialogKind } from './escape-does-not-close.js';

export const overlayFocusNotMovedRule: RuleMeta = {
  id: 'keyboard/overlay-focus-not-moved',
  engine: 'engine-keyboard',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Focus not moved into the opened dialog',
  description:
    'Opening this dialog leaves keyboard focus behind it on the page. Keyboard users have to Tab through the rest of the page to reach the dialog, and screen reader users may not know it opened.',
  fix: 'When the dialog opens, move focus into it: to the first control, or to the dialog itself with `tabindex="-1"`. Native `<dialog>` opened with `showModal()` does this for you.',
};

export interface FocusMovedInput {
  /** `stateMeta.kind` of the current state. */
  kind: string | undefined;
  /** The overlay is visible. */
  overlayVisible: boolean;
  /** document.activeElement is the overlay or inside it right after it opened. */
  focusInside: boolean;
  /**
   * The overlay was recognized by what it does (content shown on top of the page after a key
   * press, #132), not declared as a dialog. Such overlays are checked too; the engine reports
   * them as `needs-review`.
   */
  detected?: boolean;
  /**
   * For an overlay recognized by behaviour: it sits right after its trigger in the page (the
   * trigger's next element, or inside the same container below `<body>`), and the next Tab from
   * the trigger lands inside it (`nextTabIntoOverlay`).
   */
  nextTabInside?: boolean;
}

/**
 * Pure: content placed right after its trigger whose first Tab stop is the next one after the
 * trigger is in a meaningful order without moving focus (technique SCR26, "Inserting dynamic
 * content into the Document Object Model immediately following its trigger element"; failure
 * F85 is content placed away from its trigger). Like the GDS "focus is not retained" lightbox
 * (#196). Pure.
 */
export function nextTabIntoOverlay(f: { besideTrigger: boolean; nextTabInside: boolean }): boolean {
  return f.besideTrigger && f.nextTabInside;
}

/**
 * Pure analysis for keyboard/overlay-focus-not-moved. Only dialogs, declared or recognized by
 * behaviour, are expected to take focus. An overlay recognized by behaviour (no dialog role)
 * placed right after its trigger, where the next Tab goes into it, is not reported (SCR26):
 * declared dialogs still are, since the dialog pattern moves focus in.
 */
export function detectOverlayFocusNotMoved(input: FocusMovedInput): boolean {
  if (input.detected === true && input.nextTabInside === true) return false;
  return (
    (isDialogKind(input.kind) || input.detected === true) &&
    input.overlayVisible &&
    !input.focusInside
  );
}
