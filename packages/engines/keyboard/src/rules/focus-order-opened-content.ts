import type { RuleMeta, Tier } from '@clear-a11y/core';

export const focusOrderOpenedContentRule: RuleMeta = {
  id: 'keyboard/focus-order-opened-content',
  engine: 'engine-keyboard',
  wcag: ['2.4.3'],
  tier: 'likely',
  title: 'Opened menu or panel is far from its control in the Tab order',
  description:
    'A button opens a menu or panel but leaves focus on the button, and the new content sits somewhere else in the HTML (often at the end of the page), so the next Tab presses go to other controls first (failure F85). Keyboard and switch users have to Tab through unrelated parts of the page, or all the way round it, to reach what they just opened.',
  fix: 'Put the menu or panel in the HTML right after the control that opens it, so the next Tab goes into it. If it must live elsewhere (a portal), move focus into it when it opens and back to the control when it closes.',
};

/** State kinds (from `stateMeta.kind`) the check runs in: non-modal content opened by a control. */
export const OPENED_CONTENT_KINDS = ['menu', 'popover', 'disclosure', 'accordion'];

export const isOpenedContentKind = (kind: string | undefined): boolean =>
  kind !== undefined && OPENED_CONTENT_KINDS.includes(kind);

/** Tab presses the check makes at most, from the control that opened the content. */
export const MAX_REACH_PRESSES = 12;

/** Where focus was after one Tab press from the control (read in the page). */
export interface ReachStep {
  /** In the opened content, somewhere else on the page, or nowhere (left the document). */
  place: 'inside' | 'outside' | 'none';
  /** Selector of the focused element, null for none. */
  selector: string | null;
  /** The opened content is still showing. */
  open: boolean;
}

export interface ContentReach {
  /**
   * - `reached`: a press put focus in the content.
   * - `not-reached`: `MAX_REACH_PRESSES` presses and focus never got there, with the content open.
   * - `left-page`: Tab left the document before reaching it (it comes earlier in the order).
   * - `closed`: the content closed before focus got there (it closes when focus leaves the control).
   */
  outcome: 'reached' | 'not-reached' | 'left-page' | 'closed';
  /** Distinct stops outside the content that Tab went through first, in order. */
  before: string[];
}

/**
 * Pure: how far the opened content is from its control in the Tab order, from the steps of
 * `MAX_REACH_PRESSES` presses at most (the engine stops pressing at the first step that is inside,
 * nowhere or closed).
 */
export function stopsUntilContent(steps: readonly ReachStep[]): ContentReach {
  const before: string[] = [];
  for (const step of steps) {
    if (step.place === 'inside') return { outcome: 'reached', before };
    if (!step.open) return { outcome: 'closed', before };
    if (step.place === 'none') return { outcome: 'left-page', before };
    if (step.selector && !before.includes(step.selector)) before.push(step.selector);
  }
  return { outcome: 'not-reached', before };
}

/** Unrelated stops before the content that still only need a person to look. */
export const REVIEW_STOPS = 2;

/**
 * Pure analysis for keyboard/focus-order-opened-content (F85). Null when there is nothing to report:
 * - focus was moved into the content when it opened, or the content holds nothing Tab can reach
 *   (the engine doesn't call this then);
 * - the first Tab goes into the content (it follows the control in the Tab order);
 * - the content closed before focus got there: a menu that closes when focus leaves its button is
 *   reached some other way (arrow keys) or not at all, which the widget contracts check.
 * `needs-review` when one or two stops come first (a toolbar's other buttons before a shared panel
 * may be fine), `likely` when more come first or Tab never reaches it.
 */
export function detectFocusOrderOpenedContent(reach: ContentReach): Tier | null {
  switch (reach.outcome) {
    case 'closed':
      return null;
    case 'reached':
      if (reach.before.length === 0) return null;
      return reach.before.length <= REVIEW_STOPS ? 'needs-review' : 'likely';
    case 'not-reached':
    case 'left-page':
      return 'likely';
  }
}
