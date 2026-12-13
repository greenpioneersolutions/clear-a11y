import type { RuleMeta } from '@clear-a11y/core';

export const focusRemovedRule: RuleMeta = {
  id: 'keyboard/focus-removed',
  engine: 'engine-keyboard',
  wcag: ['2.4.7', '2.1.1', '3.2.1'],
  tier: 'violation',
  title: 'Focus removed by script',
  description:
    'Tab reaches this element, and a script takes focus away from it straight away (for example `onfocus="this.blur()"`), so focus falls back to the page (failure F55). Sighted keyboard users cannot see where they are, and keyboard-only and switch users cannot activate the control: Enter and Space have nothing to act on.',
  fix: 'Never call blur() or move focus away from a focus handler. To change how focus looks, style it with :focus-visible instead of removing it, e.g. `a:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }`.',
};

/** What the walk recorded about one stop. */
export interface FocusRemovedInput {
  /**
   * Tab moved focus onto the element and, one tick later with no key pressed, nothing had focus
   * (`WalkStop.dropped`).
   */
  dropped?: boolean;
  /** Visible after the tick (an element that hid itself loses focus for another reason). */
  visible: boolean;
  /** Visually hidden or under 4 px: a focus sentinel, not a control people see. */
  tiny: boolean;
  role: string;
  tag: string;
}

export interface FocusRemovedResult {
  /** 2.4.7 and 3.2.1 always (F55); 2.1.1 too when the element is a control. */
  wcag: string[];
  /** The element is a control, so it can't be operated from the keyboard once focus is gone. */
  control: boolean;
}

const CONTROL_ROLES = new Set([
  'link',
  'button',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'treeitem',
  'gridcell',
]);
// An <a> is a control only with an href, which roleOf reports as 'link'.
const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea', 'summary']);

/**
 * Pure analysis for keyboard/focus-removed (failure F55: script removes focus when focus is
 * received). A deterministic `violation` when Tab reached a visible element and a tick later
 * nothing had focus. Elements that hid themselves (focus fixup, not a script removing focus) and
 * visually hidden sentinels are left out. Focus moved to another element is a change of context
 * for keyboard/context-change-on-focus, not this rule.
 */
export function detectFocusRemoved(input: FocusRemovedInput): FocusRemovedResult | null {
  if (!input.dropped) return null;
  if (!input.visible || input.tiny) return null;
  const control = CONTROL_ROLES.has(input.role) || CONTROL_TAGS.has(input.tag);
  return { wcag: control ? ['2.4.7', '2.1.1', '3.2.1'] : ['2.4.7', '3.2.1'], control };
}
