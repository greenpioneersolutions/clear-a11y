import type { RuleMeta } from '@clear-a11y/core';
import type { Problem, Step } from '../lib/types.js';

export const feedKeyboardRule: RuleMeta = {
  id: 'widgets/feed-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Keyboard users can get past a feed that loads more as they go',
  description:
    'Presses Tab through each role="feed" that has focusable content after it. When new articles keep loading as focus moves through the feed, focus never gets past it within the walk, and Control+End (the ARIA Authoring Practices key for leaving a feed) does not move focus past it either, keyboard users cannot reach the content after the feed, such as the footer links (2.1.1).',
  fix: 'Let keyboard users get past the feed: load more articles with a "Load more" button instead of on scroll, or stop loading after a set number and show the button, or support Control+End to move focus to the first focusable element after the feed (and Control+Home to the one before it). Tell people about the keys near the feed.',
};

/** Where focus was after a key, relative to the feed. */
export type FeedFocus = 'inside' | 'after' | 'before' | 'none';

export interface FeedObservation {
  feed: string;
  /** The first focusable element after the feed, in page order. */
  after: string;
  /** Articles in the feed at the start of the walk, and at its end. */
  articlesBefore: number;
  articlesAfter: number;
  /** Tab presses tried. */
  presses: number;
  /** The walk got focus past the feed. */
  reachedAfter: boolean;
  /** Where Control+End put focus (null when it wasn't tried). */
  escape: FeedFocus | null;
  steps: Step[];
}

/**
 * Pure: judges one feed from the Tab walk. `likely`, never a `violation`: the walk has a cap, so
 * a feed that stops loading further on can't be ruled out.
 */
export function evaluateFeed(obs: FeedObservation): Problem[] {
  if (obs.reachedAfter) return [];
  if (obs.articlesAfter <= obs.articlesBefore) return [];
  if (obs.escape === 'after') return [];
  return [
    {
      ruleId: feedKeyboardRule.id,
      wcag: ['2.1.1'],
      tier: 'likely',
      confidence: 0.75,
      selector: obs.feed,
      message: `New articles keep loading as focus moves through this feed (${obs.articlesBefore} at the start, ${obs.articlesAfter} after ${obs.presses} presses of Tab), so keyboard users never get to "${obs.after}" after it, and Control+End doesn't move focus past the feed either.`,
      data: {
        after: obs.after,
        articlesBefore: obs.articlesBefore,
        articlesAfter: obs.articlesAfter,
        escape: obs.escape,
        steps: obs.steps,
      },
    },
  ];
}
