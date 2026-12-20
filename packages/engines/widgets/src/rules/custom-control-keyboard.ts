import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const customControlKeyboardRule: RuleMeta = {
  id: 'widgets/custom-control-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Custom controls work with Enter and Space, not only a click',
  description:
    'Clicks each focusable custom control (an element given role="button", "link", "checkbox", "switch", "tab" or "menuitem" that is not a native control, a link given role="button", or a focusable element with a pointer cursor and no role), then presses Enter and Space on it, each on a fresh page. A control that does something on a click but nothing on either key blocks keyboard users (2.1.1). A button that works with only one of the two keys, a link that ignores Enter, or a checkbox or switch that ignores Space is asked about.',
  fix: 'Use a native <button> (or <a href> to go somewhere, <input type="checkbox"> to check). If the element must stay custom, handle Enter and Space in a keydown listener that does what the click does (Enter only for a link, Space for a checkbox or switch).',
};

/** Roles that behave like a button: Enter and Space both activate them. */
const BUTTON_LIKE = new Set(['button', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
/** Roles that toggle with Space (the APG checkbox and switch patterns). */
const SPACE_TOGGLES = new Set(['checkbox', 'switch']);

/** The roles that make an element a custom control for this rule. */
export const CUSTOM_CONTROL_ROLES: ReadonlySet<string> = new Set([
  ...BUTTON_LIKE,
  ...SPACE_TOGGLES,
  'link',
]);

/** What each action did, recorded on its own fresh load of the page. */
export interface ActivationObservation {
  selector: string;
  /** Explicit role, or null for a focusable element with no role (a styled div). */
  role: string | null;
  /** An `<a href>` given a widget role: Enter follows the link natively. */
  link?: boolean;
  /** The action changed something: content, ARIA state, the address, focus, or went to a page. */
  click: boolean;
  enter: boolean;
  space: boolean;
}

const roleText = (o: ActivationObservation) =>
  o.role === null
    ? 'This focusable element'
    : o.link
      ? `This link with role="${o.role}"`
      : `This element with role="${o.role}"`;

/**
 * Pure: compares a mouse click with Enter and with Space. Nothing is reported when the click
 * changes nothing, since then there is nothing to compare with.
 *
 * - `violation` (2.1.1): the click changes something and neither key does.
 * - `needs-review`: the control works from the keyboard, but not with the key its role promises:
 *   a button (or tab or menu item) with only one of Enter and Space, a link without Enter, a
 *   checkbox or switch without Space. Elements with no role are only reported for the violation:
 *   at/role-missing already reports the missing role (4.1.2).
 */
export function activationVerdict(o: ActivationObservation): Problem[] {
  if (!o.click) return [];
  const base = { ruleId: customControlKeyboardRule.id, selector: o.selector };
  if (!o.enter && !o.space) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.9,
        message: `${roleText(o)} does something when clicked, but pressing Enter or Space on it does nothing, so keyboard and switch users cannot use it.`,
        data: { role: o.role, click: o.click, enter: o.enter, space: o.space },
      },
    ];
  }
  if (o.role === null) return [];
  let missing: 'Enter' | 'Space' | null = null;
  if (BUTTON_LIKE.has(o.role) && o.enter !== o.space) missing = o.enter ? 'Space' : 'Enter';
  else if (o.role === 'link' && !o.enter) missing = 'Enter';
  else if (SPACE_TOGGLES.has(o.role) && !o.space) missing = 'Space';
  if (!missing) return [];
  const works = missing === 'Enter' ? 'Space' : 'Enter';
  const expectation =
    o.role === 'link'
      ? 'people expect Enter to follow a link'
      : SPACE_TOGGLES.has(o.role)
        ? `people expect Space to toggle a ${o.role}`
        : `people expect both keys to press a ${o.role === 'button' ? 'button' : o.role}, as they do on a native button`;
  return [
    {
      ...base,
      wcag: ['2.1.1', '4.1.2'],
      tier: 'needs-review',
      confidence: 0.5,
      message: `${roleText(o)} works with a click and with ${works}, but ${missing} does nothing. Keyboard users can still use it, but ${expectation}, and screen readers announce it by its role.`,
      question: `Should ${missing} also activate this control, as its role "${o.role}" tells screen reader users it will?`,
      data: { role: o.role, click: o.click, enter: o.enter, space: o.space },
    },
  ];
}
