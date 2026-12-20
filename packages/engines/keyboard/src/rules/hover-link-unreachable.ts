import type { RuleMeta } from '@clear-a11y/core';

export const hoverLinkUnreachableRule: RuleMeta = {
  id: 'keyboard/hover-link-unreachable',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: "Links shown on hover can't be reached by keyboard",
  description:
    "Resting the pointer on this element shows links, such as a drop-down submenu, but the keyboard never gets to them: Tab skips them, and Enter, Space and the arrow keys on the element don't open them or move focus into them. Keyboard-only, switch and voice control users can't use those links.",
  fix: 'Make the submenu open from the keyboard too. Put a button next to the top-level link that toggles the submenu (`<button type="button" aria-expanded="false" aria-controls="sub-services">`), or at least show it while focus is inside the item (`.nav li:hover > ul, .nav li:focus-within > ul { display: block; }`).',
};

/** What the keyboard check found out about one link a hover revealed. */
export interface HoverLinkFacts {
  selector: string;
  name: string;
  href: string;
  /**
   * Tab can stop on it while the menu is closed: it is rendered and in the Tab order even though
   * it can't be seen (a menu hidden with `opacity: 0` or clipping). Tab will get there.
   */
  tabbableAtRest: boolean;
  /**
   * From the trigger, focus landed on it with Tab, or Enter, Space or an arrow key made it
   * reachable (moved focus onto it, or opened the menu so Tab can reach it).
   */
  reached: boolean;
  /**
   * Another visible link on the page, in the Tab order, goes to the same address (not to this
   * page), so keyboard users can get there another way.
   */
  sameTargetElsewhere: boolean;
}

/**
 * Pure analysis for keyboard/hover-link-unreachable (2.1.1): the links a hover revealed that the
 * keyboard can't reach in any of the ways checked. Empty when every link is reachable.
 */
export function detectHoverLinkUnreachable(links: readonly HoverLinkFacts[]): HoverLinkFacts[] {
  return links.filter((l) => !l.tabbableAtRest && !l.reached && !l.sameTargetElsewhere);
}

/** Keys tried from the trigger, in order. Enter and Space are skipped when pressing them is unsafe. */
export const HOVER_KEYS = ['Tab', 'Enter', 'Space', 'ArrowDown', 'ArrowRight'] as const;
export type HoverKey = (typeof HOVER_KEYS)[number];

/** The keys worth pressing on an entry point. Pure. */
export function keysToTry(entry: {
  /** Enter on it would follow a link to another page. */
  navigates: boolean;
  /** Enter or Space on it could submit a form (a submit button inside a form). */
  submits: boolean;
  /** Its name says pressing it could change data or a setting ("Sign out", "Accept"). */
  unsafe?: boolean;
}): HoverKey[] {
  return HOVER_KEYS.filter((k) => {
    if (k === 'Enter') return !entry.navigates && !entry.submits && !entry.unsafe;
    if (k === 'Space') return !entry.submits && !entry.unsafe;
    return true;
  });
}

const KEY_LABEL: Record<HoverKey, string> = {
  Tab: 'Tab',
  Enter: 'Enter',
  Space: 'Space',
  ArrowDown: 'Down Arrow',
  ArrowRight: 'Right Arrow',
};

/** The message for a trigger with unreachable links. Pure. */
export function hoverLinkMessage(input: {
  triggerName: string;
  trigger: string;
  unreachable: readonly Pick<HoverLinkFacts, 'name' | 'selector'>[];
  total: number;
  keys: readonly HoverKey[];
  hasEntry: boolean;
}): string {
  const who = input.triggerName ? `"${input.triggerName}"` : input.trigger;
  const names = input.unreachable
    .slice(0, 5)
    .map((l) => (l.name ? `"${l.name}"` : l.selector))
    .join(', ');
  const more = input.unreachable.length > 5 ? ` and ${input.unreachable.length - 5} more` : '';
  const count =
    input.unreachable.length === input.total
      ? `${input.total} link${input.total === 1 ? '' : 's'}`
      : `${input.unreachable.length} of its ${input.total} links`;
  const pressed = input.keys.filter((k) => k !== 'Tab').map((k) => KEY_LABEL[k]);
  const keys =
    pressed.length > 1 ? `${pressed.slice(0, -1).join(', ')} and ${pressed.at(-1)}` : pressed[0];
  const how = !input.hasEntry
    ? `nothing in ${who} can take keyboard focus, and Tab skips them`
    : keys
      ? `Tab skips them, and ${keys} on ${who} don't open them or move focus into them`
      : `Tab from ${who} skips them`;
  return `Hovering ${who} shows ${count} (${names}${more}) that keyboard users can't reach: ${how}. Keyboard-only, switch and voice control users can't use these links.`;
}
