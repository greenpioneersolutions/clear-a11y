import type { RuleMeta } from '@clear-a11y/core';
import type { Problem, Step } from '../lib/types.js';

export const navMenuKeyboardRule: RuleMeta = {
  id: 'widgets/nav-menu-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '2.4.3'],
  tier: 'violation',
  title: 'Navigation menus open and reach their links with the keyboard',
  description:
    'Opens each fly-out submenu of a site navigation (a button or link with aria-expanded or aria-haspopup inside nav, whose hidden list holds links) with the keyboard, then presses Tab and Down Arrow to walk into it and Escape to close it. A submenu that a key opens but whose links no key reaches blocks keyboard users (2.1.1). Escape that closes the submenu but drops focus on the page or on a hidden link loses their place (2.4.3). Escape that does nothing is left to keyboard/escape-does-not-close.',
  fix: 'Follow the ARIA Authoring Practices disclosure navigation menu: a native <button aria-expanded aria-controls> opens the submenu with Enter or Space, the submenu follows the button in the DOM so Tab moves into its links, the submenu stays open while focus is inside it, and Escape closes it and puts focus back on the button.',
};

/** Keys that may open a submenu from its trigger, in the order tried. */
export const NAV_OPEN_KEYS = ['Enter', 'Space', 'ArrowDown'] as const;
/** How a submenu was opened: a key, or focus alone (menus that open on :focus-within). */
export type NavOpen = (typeof NAV_OPEN_KEYS)[number] | 'focus';

/** One link of the open submenu. */
export interface NavLink {
  selector: string;
  /** tabIndex >= 0: Tab stops on it when it is rendered. */
  tabbable: boolean;
}

/** A walk into the open submenu with one key (Tab or Down Arrow). */
export interface NavWalk {
  key: 'Tab' | 'ArrowDown';
  /** Where focus went after each press, starting on the trigger. */
  steps: Step[];
  /** Submenu links that took focus while shown. */
  reached: string[];
  /** The submenu closed before the walk reached all its links. */
  closedEarly: boolean;
}

/** Where focus is after Escape. */
export type NavFocusAfter = 'trigger' | 'body' | 'hidden' | 'other';

export interface NavMenuObservation {
  trigger: string;
  submenu: string;
  /** How the keyboard opened the submenu, or null when nothing but the mouse does. */
  opened: NavOpen | null;
  /** Links shown in the open submenu (at most a handful are read). */
  links: NavLink[];
  walks: NavWalk[];
  /** Escape pressed with focus on a submenu link (null when no link took focus). */
  escape: { closed: boolean; focus: NavFocusAfter } | null;
}

const base = { ruleId: navMenuKeyboardRule.id };

const list = (selectors: readonly string[], max = 3) =>
  selectors.slice(0, max).join(', ') +
  (selectors.length > max ? ` and ${selectors.length - max} more` : '');

const openedBy = (o: NavOpen) => (o === 'focus' ? 'when it takes focus' : `with ${o}`);

/**
 * Pure: judges one navigation submenu from what the keys did.
 *
 * - `violation` (2.1.1): a key opens the submenu, but some of its links can't be reached: they
 *   are out of the Tab sequence and Down Arrow doesn't reach them, or the submenu closes before
 *   focus gets to them.
 * - `likely` (2.1.1): links in the Tab sequence that the walk didn't reach while the submenu
 *   stayed open (they may come much later in the Tab order).
 * - `likely` (2.4.3): Escape closes the submenu and leaves focus on the page body or on a link
 *   nobody can see.
 *
 * Not reported twice: a submenu only the mouse opens is left to widgets/disclosure-keyboard
 * (click) and keyboard/hover-link-unreachable (hover), and Escape that leaves a submenu drawn over
 * the page open to keyboard/escape-does-not-close.
 */
export function evaluateNavMenu(obs: NavMenuObservation): Problem[] {
  if (obs.opened === null || obs.links.length === 0) return [];
  const problems: Problem[] = [];
  const reached = new Set(obs.walks.flatMap((w) => w.reached));
  const missing = obs.links.filter((l) => !reached.has(l.selector));
  const steps = obs.walks.find((w) => w.key === 'Tab')?.steps ?? obs.walks[0]?.steps ?? [];
  if (missing.length) {
    // Only Tab's walk counts: a submenu that closes on Down Arrow may simply not use arrow keys.
    const closedEarly = obs.walks.some((w) => w.key === 'Tab' && w.closedEarly);
    const blocked = missing.filter((l) => !l.tabbable || closedEarly);
    const names = list(missing.map((l) => l.selector));
    const how = openedBy(obs.opened);
    if (blocked.length) {
      problems.push({
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.9,
        selector: obs.trigger,
        message: closedEarly
          ? `This navigation submenu opens ${how}, but it closes again before Tab reaches ${missing.length === obs.links.length ? 'any of its links' : names}, so keyboard users cannot follow ${missing.length === 1 ? 'that link' : 'those links'}.`
          : `This navigation submenu opens ${how}, but ${missing.length === obs.links.length ? 'none of its links' : names} can be reached: ${missing.length === 1 ? 'it is' : 'they are'} not in the Tab sequence and Down Arrow does not move to ${missing.length === 1 ? 'it' : 'them'}.`,
        data: { submenu: obs.submenu, missing: missing.map((l) => l.selector), steps },
      });
    } else {
      problems.push({
        ...base,
        wcag: ['2.1.1'],
        tier: 'likely',
        confidence: 0.6,
        selector: obs.trigger,
        message: `This navigation submenu opens ${how} and stays open, but pressing Tab from its button did not reach ${names} within ${Math.max(0, steps.length - 1)} presses, so keyboard users may not find ${missing.length === 1 ? 'that link' : 'those links'}.`,
        data: { submenu: obs.submenu, missing: missing.map((l) => l.selector), steps },
      });
    }
  }
  if (obs.escape?.closed && (obs.escape.focus === 'body' || obs.escape.focus === 'hidden')) {
    problems.push({
      ...base,
      wcag: ['2.4.3'],
      tier: 'likely',
      confidence: 0.75,
      selector: obs.trigger,
      message:
        obs.escape.focus === 'body'
          ? 'Escape closes this navigation submenu but focus falls back to the page itself, so keyboard users lose their place and the next Tab starts from the top of the page.'
          : 'Escape closes this navigation submenu but leaves focus on a link inside it that is now hidden, so keyboard users cannot see where focus is.',
      data: { submenu: obs.submenu, focus: obs.escape.focus },
    });
  }
  return problems;
}
