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

// The check is a trace monitor: `focusContained` in ../lib/monitors/focus-contained.ts (#196).

/**
 * How a dialog says it is modal: `native` for a `<dialog>` opened with `showModal()`, `aria` for
 * `aria-modal="true"`, null when it says neither.
 */
export type DialogModality = 'native' | 'aria' | null;

/**
 * Tier for a declared dialog that lets focus out. `likely` when it says it is modal
 * (`aria-modal="true"`, or `showModal()`): the page promised the rest is out of reach.
 * `needs-review` otherwise: a non-modal dialog may let focus out on purpose (Understanding 2.4.3).
 */
export function dialogContainTier(modal: DialogModality): Tier {
  return modal ? 'likely' : 'needs-review';
}
