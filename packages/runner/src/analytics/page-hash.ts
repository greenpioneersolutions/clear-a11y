import { createHmac } from 'node:crypto';
import {
  DEFAULT_STATE_ONLY_ENGINES,
  familyOfEngine,
  type IncompletePage,
  type ScanResult,
} from '@clear-a11y/core';

/**
 * Identity of one scanned page: viewport, state and origin plus path. Query and fragment are
 * dropped so session ids and tokens in them never reach a hash input, and a page that only differs
 * by query string counts once.
 */
export function pageKey(url: string, state: string, viewport: string): string {
  let location: string;
  let query = '';
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      location = `${u.origin}${u.pathname}`;
      query = u.search;
    } else throw new Error('not an http url');
  } catch {
    const noFragment = url.split('#')[0] ?? url;
    const at = noFragment.indexOf('?');
    location = at === -1 ? noFragment : noFragment.slice(0, at);
    query = at === -1 ? '' : noFragment.slice(at);
  }
  // Storybook renders every story on iframe.html, so the story id is what tells pages apart.
  if (location.endsWith('iframe.html')) {
    const id = new URLSearchParams(query).get('id');
    if (id) location += `?id=${id}`;
  }
  return `${viewport} ${state} ${location}`;
}

/** HMAC-SHA256 of the page key with the organization's salt, as the first 32 hex characters. */
export function hashPage(salt: string, key: string): string {
  return createHmac('sha256', salt).update(key).digest('hex').slice(0, 32);
}

/**
 * The `incompletePages` entries that cost run analytics coverage: those of engines outside the
 * opt-in families. An opt-in engine's entry (ai, pdf, persona) always flags its family in
 * `incompleteFamilies` too, and the run event drops that family from `coverage.optIn`, so the
 * server already ignores its missing findings; the entry stays for diffs and retests
 * (decision 46).
 */
export function analyticsGaps(
  incompletePages: readonly IncompletePage[] | undefined,
): IncompletePage[] {
  return (incompletePages ?? []).filter((entry) => !familyOfEngine(entry.engine));
}

/**
 * Keys of every url x state x viewport that was scanned cleanly: pages that failed to load are
 * out, and so is any key an engine reported an error on, or that an engine outside the opt-in
 * families did not finish (`incompletePages`, any reason or rule id, ADR 0026; see
 * `analyticsGaps`). An error or entry of a `DEFAULT_STATE_ONLY_ENGINES` engine (engine-states) on
 * `default` leaves out every state of that page view, since its findings are tagged with the
 * states it opened there. Deduplicated and sorted.
 */
export function coveredPageKeys(
  result: Pick<ScanResult, 'pages' | 'errors' | 'incompletePages'>,
): string[] {
  const stops = [...result.errors, ...analyticsGaps(result.incompletePages)];
  const failed = new Set(stops.map((e) => pageKey(e.url, e.state, e.viewport)));
  // Page views (keyed by their default state) where every state is out.
  const wholeView = new Set(
    stops
      .filter((e) => e.state === 'default' && DEFAULT_STATE_ONLY_ENGINES.includes(e.engine))
      .map((e) => pageKey(e.url, 'default', e.viewport)),
  );
  const keys = new Set<string>();
  for (const page of result.pages) {
    if (page.error || wholeView.has(pageKey(page.url, 'default', page.viewport))) continue;
    for (const state of page.states) {
      const key = pageKey(page.url, state, page.viewport);
      if (!failed.has(key)) keys.add(key);
    }
  }
  return [...keys].sort();
}
