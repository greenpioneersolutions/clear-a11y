import type { RuleMeta, Tier } from '@clear-a11y/core';

export const overlayFocusNotContainedRule: RuleMeta = {
  id: 'keyboard/overlay-focus-not-contained',
  engine: 'engine-keyboard',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Focus not kept inside the open overlay',
  description:
    'While this dialog or overlay is open on top of the page, Tab or Shift+Tab moves keyboard focus out of it to the page behind. Keyboard users lose their place under the overlay, often where they cannot see focus, and screen reader users may read content the overlay is meant to block. `likely` when the dialog says it is modal; a human decides otherwise, because a non-modal panel may let focus out on purpose.',
  fix: 'If the overlay is modal, keep Tab and Shift+Tab inside it while it is open, and close it with Escape. Native `<dialog>` opened with `showModal()` does this for you. Otherwise, place it right after its trigger in the page so the Tab order stays logical.',
};

/** Where focus was after one Tab press from inside the overlay. */
export interface ContainStep {
  /** `inside` the overlay, on an element `outside` it, or `none` (the browser UI or the body). */
  place: 'inside' | 'outside' | 'none';
  /** The overlay was still open after the press. */
  overlayOpen: boolean;
  /** The focused element (null for `none`). */
  selector: string | null;
}

/**
 * How a dialog says it is modal: `native` for a `<dialog>` opened with `showModal()`, `aria` for
 * `aria-modal="true"`, null when it says neither.
 */
export type DialogModality = 'native' | 'aria' | null;

/**
 * Pure analysis for keyboard/overlay-focus-not-contained. `steps` are the Tab presses made with
 * focus starting inside the open overlay. Returns the first press that put focus on the page
 * behind it while it was still open, or null. A stop in the browser UI is not an escape: Chromium
 * lets Tab leave a native modal dialog to the address bar, and the next press comes back inside.
 * When the overlay closed by itself, reading stops there.
 */
export function detectOverlayFocusNotContained(
  steps: readonly ContainStep[],
): { index: number; selector: string | null } | null {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i] as ContainStep;
    if (!step.overlayOpen) return null;
    if (step.place === 'outside') return { index: i, selector: step.selector };
  }
  return null;
}

/** Where focus first left a declared dialog: the key, the press (0-based) and the element. */
export interface DialogEscape {
  key: 'Tab' | 'Shift+Tab';
  index: number;
  selector: string | null;
}

/**
 * Pure analysis for a declared dialog (one the state explorer opened): reads the Tab presses
 * first, then the Shift+Tab presses, each made from the dialog's first control. One result per
 * dialog, never one per press: the first way out found, or null when focus stayed inside both ways.
 */
export function detectDialogFocusNotContained(
  forward: readonly ContainStep[],
  backward: readonly ContainStep[],
): DialogEscape | null {
  const tab = detectOverlayFocusNotContained(forward);
  if (tab) return { key: 'Tab', ...tab };
  const shiftTab = detectOverlayFocusNotContained(backward);
  if (shiftTab) return { key: 'Shift+Tab', ...shiftTab };
  return null;
}

/**
 * Tier for a declared dialog that lets focus out. `likely` when it says it is modal
 * (`aria-modal="true"`, or `showModal()`): the page promised the rest is out of reach.
 * `needs-review` otherwise: a non-modal dialog may let focus out on purpose (Understanding 2.4.3).
 */
export function dialogContainTier(modal: DialogModality): Tier {
  return modal ? 'likely' : 'needs-review';
}
