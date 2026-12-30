import type { IncompletePage, ScannedPage } from '@clear-a11y/core';
import { ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';

/**
 * engine-states runs only in a page view's `default` state, but its findings are tagged with the
 * states it opened (`form-empty#signup`, `disclosure:open#faq`), the same ids discovery lists in
 * the page's `states`. So an entry it reported on `default` stands for every state of that page
 * view: returns `entries` plus a copy of each such entry for every other state in `page.states`
 * (same url, viewport, engine, reason and rule id), so reports list each affected state. Diffs,
 * retests and page hashes already treat its `default` entries as covering every state (core
 * `stopCoversFinding` and `DEFAULT_STATE_ONLY_ENGINES`, ADR 0026). Entries for other engines,
 * pages, viewports or states are returned as they are. Not deduped: assemblers use
 * `incompletePagesField`. At a recorded flow's step the page's own state is the step's (`base`,
 * `checkout/basket`), and the states opened there are written under it (ADR 0035, section 4).
 */
export function expandStatesIncomplete(
  entries: readonly IncompletePage[],
  page: Pick<ScannedPage, 'url' | 'viewport' | 'states'>,
  base = 'default',
): IncompletePage[] {
  const cut = entries.filter(
    (e) =>
      e.engine === STATES_ENGINE &&
      e.state === base &&
      e.url === page.url &&
      e.viewport === page.viewport,
  );
  const others = page.states.filter((s) => s !== base);
  return [...entries, ...cut.flatMap((e) => others.map((state) => ({ ...e, state })))];
}
