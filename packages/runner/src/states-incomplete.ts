import type { IncompletePage, ScannedPage } from '@clear-a11y/core';
import { ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';

/**
 * engine-states runs only in a page view's `default` state, but its findings are tagged with the
 * states it opened (`form-empty#signup`, `disclosure:open#faq`), the same ids discovery lists in
 * the page's `states`. So a time-budget entry it reported on `default` stands for every state of
 * that page view: returns `entries` plus a copy of each such entry for every other state in
 * `page.states` (same url, viewport, engine and reason), so diffs, retests and page hashes don't
 * count its findings in those states as checked (ADR 0026). Entries for other engines, pages,
 * viewports or states are returned as they are. Not deduped: assemblers use `incompletePagesField`.
 */
export function expandStatesIncomplete(
  entries: readonly IncompletePage[],
  page: Pick<ScannedPage, 'url' | 'viewport' | 'states'>,
): IncompletePage[] {
  const cut = entries.filter(
    (e) =>
      e.engine === STATES_ENGINE &&
      e.state === 'default' &&
      e.url === page.url &&
      e.viewport === page.viewport,
  );
  const others = page.states.filter((s) => s !== 'default');
  return [...entries, ...cut.flatMap((e) => others.map((state) => ({ ...e, state })))];
}
