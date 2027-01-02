import { evaluateFeed, feedKeyboardRule, type FeedFocus } from '../../rules/feed-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Step, Widget } from '../types.js';

/** Tab presses from the first stop in the feed before the walk gives up. */
export const FEED_MAX_TABS = 60;
/** The APG key that moves focus to the first focusable element after the feed. */
export const FEED_ESCAPE_KEY = 'Control+End';

interface FeedRead {
  /** Articles owned by the feed. */
  articles: number;
  /** The first visible, tabbable element in the feed. */
  first: string | null;
  /** The first visible, tabbable element after the feed, in page order. */
  after: string | null;
  focus: FeedFocus;
}

/** Runs in the page: the feed's articles, its first stop, the first stop after it, and focus. */
function readFeed(selector: string): FeedRead | null {
  const h = window.__clearA11y!;
  const feed = document.querySelector(selector);
  if (!feed) return null;
  const FOCUSABLE =
    'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const MAX_SCAN = 2_000;
  const tabbable = (el: Element) =>
    (el as HTMLElement).tabIndex >= 0 &&
    !(el as HTMLButtonElement).disabled &&
    !el.closest('[inert], [hidden]') &&
    h.isVisible(el);
  const articles = Array.from(feed.querySelectorAll('[role~="article"], article')).filter(
    (a) => a.closest('[role~="feed"]') === feed,
  ).length;
  const inFeed = Array.from(feed.querySelectorAll(FOCUSABLE)).slice(0, MAX_SCAN);
  const first = inFeed.find(tabbable) ?? (tabbable(feed) ? feed : null);
  let after: Element | null = null;
  const all = document.querySelectorAll(FOCUSABLE);
  for (let i = 0; i < all.length && i < MAX_SCAN * 4; i++) {
    const el = all[i]!;
    if (feed.contains(el)) continue;
    if (!(feed.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (tabbable(el)) {
      after = el;
      break;
    }
  }
  const active = document.activeElement;
  let focus: FeedFocus = 'none';
  if (active && active !== document.body) {
    if (feed === active || feed.contains(active)) focus = 'inside';
    else if (feed.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING)
      focus = 'after';
    else focus = 'before';
  }
  return {
    articles,
    first: first ? h.selector(first) : null,
    after: after ? h.selector(after) : null,
    focus,
  };
}

/**
 * Feed: from the first stop in the feed, press Tab (up to `FEED_MAX_TABS`) and watch whether
 * focus gets past the feed while articles load; if it doesn't and the feed grew, try Control+End.
 * Nothing is activated.
 */
export async function runFeed(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const start = await drv.evaluate(readFeed, widget.selector);
  // Nothing after the feed to get to, or nothing in it to start from.
  if (!start || !start.after || !start.first) return [];
  await drv.focus(start.first);
  const steps: Step[] = [];
  let last = start;
  let reachedAfter = false;
  let presses = 0;
  for (let i = 0; i < FEED_MAX_TABS; i++) {
    const focused = await drv.press('Tab');
    presses++;
    steps.push({ key: 'Tab', focused });
    const r = await drv.evaluate(readFeed, widget.selector);
    if (!r) return [];
    last = r;
    if (r.focus === 'after') {
      reachedAfter = true;
      break;
    }
    // Focus left the feed some other way (backwards, to the browser chrome): nothing to judge.
    if (r.focus !== 'inside') return [];
  }
  let escape: FeedFocus | null = null;
  if (!reachedAfter && last.articles > start.articles) {
    const focused = await drv.press(FEED_ESCAPE_KEY);
    steps.push({ key: FEED_ESCAPE_KEY, focused });
    escape = (await drv.evaluate(readFeed, widget.selector))?.focus ?? null;
  }
  return evaluateFeed({
    feed: widget.selector,
    after: start.after,
    articlesBefore: start.articles,
    articlesAfter: last.articles,
    presses,
    reachedAfter,
    escape,
    steps,
  });
}

export const FEED_CONTRACT: KeyboardContract = {
  kind: 'feed',
  title: 'Feed (infinite scroll)',
  roles: ['feed', 'article'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/feed/',
  ruleIds: [feedKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect: `From the first stop in the feed, Tab gets focus past the feed to the content after it within ${FEED_MAX_TABS} presses, or no new articles load on the way.`,
    },
    {
      keys: [FEED_ESCAPE_KEY],
      expect:
        'When articles keep loading as focus moves, Control+End moves focus to the first focusable element after the feed.',
    },
  ],
};
