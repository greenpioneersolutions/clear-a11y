import type { RuleMeta, Tier } from '@clear-a11y/core';

export const hoverContentNotPersistentRule: RuleMeta = {
  id: 'visual/hover-content-not-persistent',
  engine: 'engine-visual',
  wcag: ['1.4.13'],
  tier: 'likely',
  title: 'Hover or focus content disappears on its own',
  description:
    'A tooltip or popup that appears on hover or focus disappears after a short time although the pointer and focus have not moved and nobody dismissed it. People who read slowly or use magnification do not get to finish reading it.',
  fix: 'Keep the content visible until the pointer or focus leaves, the user presses Escape, or the information is no longer valid. Remove auto-hide timers.',
};

export interface HoverPersistentInput {
  /** Visible right after it appeared. */
  appeared: boolean;
  /** Still visible after waiting, with pointer/focus unchanged and no dismissal. */
  visibleAfterWait: boolean;
}

/** Pure analysis for visual/hover-content-not-persistent. */
export function detectHoverContentNotPersistent(input: HoverPersistentInput): boolean {
  return input.appeared && !input.visibleAfterWait;
}

export interface PersistentFacts extends HoverPersistentInput {
  /**
   * The content is in a live region (`role="status"`, `"alert"` or `"log"`, or `aria-live`): a
   * message such as "Copied" that may hide because it is no longer valid, which 1.4.13 allows.
   */
  live: boolean;
  /**
   * The pointer (hover) or focus was still on the trigger after the wait. When it wasn't, the
   * content may have closed because it moved, and nothing is reported.
   */
  stillOnTrigger: boolean;
}

/**
 * Pure tier for visual/hover-content-not-persistent (#211 item 3): `likely` for content that hid
 * itself while pointer and focus stayed put, `needs-review` when it is a live message that may no
 * longer be valid. Undefined when it stayed, or when the pointer or focus moved.
 */
export function classifyPersistent(f: PersistentFacts): Tier | undefined {
  if (!f.stillOnTrigger || !detectHoverContentNotPersistent(f)) return undefined;
  return f.live ? 'needs-review' : 'likely';
}

/** The question for a live message that hid itself. Context first, question last. */
export const PERSISTENT_LIVE_QUESTION =
  'This message is in a live region and hid itself while the pointer or focus stayed on its trigger. 1.4.13 allows that only when the information is no longer valid, such as a "Copied" confirmation. Was the message still valid when it disappeared?';
