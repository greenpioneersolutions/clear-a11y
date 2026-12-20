import type { RuleMeta } from '@clear-a11y/core';

export const skipLinkLateRule: RuleMeta = {
  id: 'keyboard/skip-link-late',
  engine: 'engine-keyboard',
  wcag: ['2.4.1'],
  tier: 'needs-review',
  title: 'Skip link comes after the block it should skip',
  description:
    'The page has a skip link, but keyboard users reach it only after more than five other Tab stops of the repeated navigation, and nothing else gets them past the block: no main landmark and no heading after it. By the time they find the skip link, they have already pressed Tab through most of what it skips.',
  fix: 'Make the skip link the first focusable element on the page, before the logo, the utility links and the menu: `<body><a class="skip" href="#main">Skip to main content</a><header>...</header><main id="main" tabindex="-1">...`.',
};

/** Tab stops allowed before the skip link before it is too late to be a way past the block. */
export const MAX_STOPS_BEFORE_SKIP = 5;

export interface SkipLinkLateInput {
  /**
   * Tab stops before the first skip control that goes to the content, counted from the top of the
   * page, when that control sits in the leading block (or right after it). Null when there is none.
   */
  stopsBefore: number | null;
  /** A `main` landmark or a heading after the block gets users past it anyway (ARIA11, H69). */
  otherBypass: boolean;
}

/**
 * Pure analysis for keyboard/skip-link-late: the page's skip control sits behind more than
 * `MAX_STOPS_BEFORE_SKIP` stops of the block, and no landmark or heading gets past the block.
 */
export function detectSkipLinkLate(input: SkipLinkLateInput): boolean {
  return (
    input.stopsBefore !== null && input.stopsBefore > MAX_STOPS_BEFORE_SKIP && !input.otherBypass
  );
}
