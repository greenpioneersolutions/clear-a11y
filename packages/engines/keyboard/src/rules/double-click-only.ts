import type { RuleMeta, Tier } from '@clear-a11y/core';

export const doubleClickOnlyRule: RuleMeta = {
  id: 'keyboard/double-click-only',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Action that only a double-click can do',
  description:
    "Double-clicking this element does something, such as opening it for editing, but the keyboard can't do the same: the element can't take focus, or Enter, F2 and Space on it do nothing like it. Keyboard-only, switch and voice control users can't use that feature.",
  fix: 'Give the action a keyboard way and a visible control. Add an "Edit" (or "Rename", "Open") `<button type="button">` next to the item, and, if the element is focusable, run the same action on Enter or F2, as spreadsheets and file managers do.',
};

/** Keys tried on the focused element after a double-click changed the page, in order. */
export const DOUBLE_CLICK_KEYS = ['Enter', 'F2', 'Space'] as const;
export type DoubleClickKey = (typeof DOUBLE_CLICK_KEYS)[number];

/** What the double-click probe found out about one element. */
export interface DoubleClickFacts {
  /** A double-click on it changed the page (text, rendered elements, address, its own state). */
  dblclickChanged: boolean;
  /** The element, or a control around it, takes focus with Tab, so keys could be tried. */
  focusable: boolean;
  /**
   * A key pressed on the focused element, or Enter on a button near it (an "Edit" button), left
   * the page exactly as the double-click did.
   */
  keySameResult: boolean;
  /** A key pressed on the element itself changed the page, but not the way the double-click did. */
  keyOtherChange: boolean;
}

/**
 * Pure analysis for keyboard/double-click-only (2.1.1). `likely` when a double-click changes the
 * page and the keyboard can't get to the element or no key changes anything; `needs-review` when
 * a key does something else, which may or may not be the same feature. Null when the
 * double-click changed nothing or a key gave the same result.
 */
export function classifyDoubleClick(f: DoubleClickFacts): Tier | null {
  if (!f.dblclickChanged || f.keySameResult) return null;
  if (f.focusable && f.keyOtherChange) return 'needs-review';
  return 'likely';
}

/** The message for one element. Pure. */
export function doubleClickMessage(input: {
  name: string;
  focusable: boolean;
  keyOtherChange: boolean;
  change: string;
}): string {
  const who = input.name ? `"${input.name}"` : 'This element';
  const keys = DOUBLE_CLICK_KEYS.join(', ');
  const keyboard = !input.focusable
    ? 'It can’t take keyboard focus, and no button near it does the same'
    : input.keyOtherChange
      ? `With focus on it, ${keys} change the page in a different way`
      : `With focus on it, ${keys} do nothing`;
  return `Double-clicking ${who} ${input.change}. ${keyboard}, so keyboard-only, switch and voice control users can't do the same.`;
}
