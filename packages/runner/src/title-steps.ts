import type { Finding } from '@clear-a11y/core';
import type { TitleStep } from '@clear-a11y/crawler';
import { isStaleRouteTitle, type PageTitleView } from './page-titles.js';
import { routeTitleFinding } from './route-titles.js';

/**
 * The runner's title checks over recorded steps (2.4.2, #203 item 3): the views a flow went
 * through, in order, as `@clear-a11y/crawler`'s `TitleRecorder` recorded them (the Playwright
 * fixture records one per scan and per navigation). They feed the same checks as a scan: stale
 * titles after a client-side route change, and one title on different pages (`siteTitlePass`).
 */

/**
 * `at/page-title-route-unchanged` for each step reached by a client-side route change (same
 * document) that showed another main heading at another route but kept the step before's title.
 * The finding is on the page the route change started from, in its state and viewport, as the
 * route step's are. Steps of different pages or viewports must not be mixed: pass one recorder's
 * steps at a time. Pure.
 */
export function staleTitleFindings(steps: readonly TitleStep[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 1; i < steps.length; i++) {
    const before = steps[i - 1];
    const after = steps[i];
    if (!before || !after || after.load !== 'same-document') continue;
    if (before.viewport !== after.viewport || !isStaleRouteTitle(before, after)) continue;
    out.push(
      routeTitleFinding(
        { url: before.url, state: before.state, viewport: { name: before.viewport } },
        before,
        after,
      ),
    );
  }
  return out;
}

/**
 * Recorded steps as page title views for `siteTitlePass`, in order. The site pass keeps the first
 * view of each page, so a page seen in several states or steps counts once. Pure.
 */
export function titleViewsOfSteps(steps: readonly TitleStep[]): PageTitleView[] {
  return steps.map((s) => ({
    url: s.url,
    viewport: s.viewport,
    title: s.title,
    ...(s.heading ? { heading: s.heading } : {}),
    ...(s.contentKey ? { contentKey: s.contentKey } : {}),
  }));
}

/** Whether the title checks run for a config and engine choice: when engine-at does. Pure. */
export function titleChecksSelected(
  engines: { at?: boolean | undefined } | undefined,
  only?: readonly string[],
): boolean {
  return only?.length ? only.includes('at') : engines?.at !== false;
}
