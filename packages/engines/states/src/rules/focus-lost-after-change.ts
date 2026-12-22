import type { RuleMeta } from '@clear-a11y/core';
import type { Candidate } from '../lib/classify.js';

export const focusLostAfterChangeRule: RuleMeta = {
  id: 'states/focus-lost-after-change',
  engine: 'engine-states',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Focus lost after an in-page change',
  description:
    'Pressing a control that changes the page in place (dismissing a notice, filtering a list, loading more items, closing a panel, switching a client-side view) takes that control off the page, and keyboard focus is not moved anywhere: it falls back to the page body, or stays on an element that is now hidden. Screen reader users lose their place and hear nothing about where they are, and in some browsers the next Tab starts again from the top of the page.',
  fix: 'When a control removes itself or the content around it, move focus to a sensible place in the same handler: the next item in the list, the content that was loaded, or the heading of the updated region (give a heading `tabindex="-1"` so it can take focus). For a client-side route change, move focus to the new view\'s heading.',
};

/** Most controls pressed per page to look for focus lost after an in-page change. */
export const MAX_FOCUS_LOSS_CONTROLS = 8;

/**
 * Pure: the candidates to press for states/focus-lost-after-change. Buttons (native or
 * `role="button"`) only: the candidate list already leaves out controls with destructive names,
 * submit buttons and links to other pages (the same skip lists discovery uses). Toggles that open
 * something (`aria-expanded`, `aria-haspopup`, `popovertarget`) are left to engine-keyboard's
 * overlay checks. One control per accessible name (a list of "Dismiss" buttons is pressed once),
 * at most `max`.
 */
export function pickFocusLossControls(
  candidates: readonly Candidate[],
  max = MAX_FOCUS_LOSS_CONTROLS,
): Candidate[] {
  const out: Candidate[] = [];
  const names = new Set<string>();
  for (const c of candidates) {
    if (out.length >= max) break;
    if (!c.clickable) continue;
    if (c.tag !== 'button' && c.role !== 'button') continue;
    if (c.reason === 'summary' || c.reason === 'tab') continue;
    if (c.reason === 'toggle' && (c.expanded !== undefined || c.haspopup || c.popovertarget))
      continue;
    const name = c.name.replace(/\s+/g, ' ').trim().toLowerCase();
    if (name) {
      if (names.has(name)) continue;
      names.add(name);
    }
    out.push(c);
  }
  return out;
}

/** What pressing one control did to focus, read on a freshly loaded page. */
export interface FocusAfterChange {
  /** Focus was on the control before the key press (otherwise nothing was tested). */
  focusedBefore: boolean;
  /**
   * The control sits in an overlay already on the page: a dialog, or a fixed-position box such as
   * a cookie banner or a toast. Where focus goes when those close is engine-keyboard's overlay
   * checks' business (and the cookie-banner contract of #121).
   */
  inOverlay: boolean;
  /** The pressed control is still in the document (the same node, not a copy rendered again). */
  controlConnected: boolean;
  /** The pressed control is still shown. */
  controlShown: boolean;
  /** Where focus is now: the page body (or nothing), the pressed control, or another element. */
  focus: 'body' | 'control' | 'other';
  /** The focused element is in the document. */
  focusConnected: boolean;
  /** The focused element is shown. */
  focusShown: boolean;
  /** A dialog opened: where focus goes then is engine-keyboard's overlay checks' business. */
  dialogOpened: boolean;
  /** The page's URL changed (a client-side route change through the history API or the hash). */
  urlChanged: boolean;
}

/** Where focus ended up: the body, a removed node, or a node that is now hidden. */
export type FocusLoss = 'body' | 'removed' | 'hidden';

export interface FocusLostResult {
  /** `likely`, or `needs-review` when the press also changed the URL (a client-side route). */
  tier: 'likely' | 'needs-review';
  lost: FocusLoss;
}

/**
 * Pure analysis for states/focus-lost-after-change. Reports a press that took the pressed control
 * off the page (removed, rendered again as a new node, or hidden) and left focus on the body or on
 * an element that is removed or hidden. Controls in a dialog or a fixed-position box, and presses
 * that open a dialog, are left to the overlay checks. A control that is still shown is left alone: the press did
 * not take the user's place away (a button that turns disabled while it works is another matter).
 * Focus that moved to another shown element is fine wherever it went (judging the place is not
 * deterministic). With a URL change the press was a client-side route change, where moving focus
 * is one of several accepted designs (an announcement is another), so it is asked about.
 */
export function detectFocusLostAfterChange(input: FocusAfterChange): FocusLostResult | null {
  if (!input.focusedBefore || input.inOverlay || input.dialogOpened) return null;
  if (input.controlConnected && input.controlShown) return null;
  let lost: FocusLoss | null = null;
  if (input.focus === 'body') lost = 'body';
  else if (!input.focusConnected) lost = 'removed';
  else if (!input.focusShown) lost = 'hidden';
  if (!lost) return null;
  return { tier: input.urlChanged ? 'needs-review' : 'likely', lost };
}

const LOST_WORDS: Record<FocusLoss, string> = {
  body: 'keyboard focus falls back to the page body',
  removed: 'keyboard focus is left on an element that is no longer on the page',
  hidden: 'keyboard focus is left on an element that is now hidden',
};

/** The finding's message and, for a route change, its question. Pure. */
export function describeFocusLoss(input: {
  label: string;
  controlRemoved: boolean;
  result: FocusLostResult;
  urlBefore?: string;
  urlAfter?: string;
}): { message: string; question?: string } {
  const { label, controlRemoved, result } = input;
  const gone = controlRemoved ? 'removes it from the page' : 'hides it';
  const where = LOST_WORDS[result.lost];
  if (result.tier === 'needs-review') {
    return {
      message: `Pressing ${label} changes the address (a client-side route change) and ${gone}, and ${where}. Screen reader and keyboard users are not taken to the new view and may not know it changed.`,
      question: `After pressing ${label}, the address changed from ${input.urlBefore ?? 'the page'} to ${input.urlAfter ?? 'another view'} and ${where}. Does the page tell keyboard and screen reader users about the new view another way, for example by announcing it?`,
    };
  }
  return {
    message: `Pressing ${label} changes the page and ${gone}, and ${where}. Screen reader users lose their place, and in some browsers the next Tab starts again from the top of the page.`,
  };
}
