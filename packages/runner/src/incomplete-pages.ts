import type { IncompletePage } from '@clear-a11y/core';

const KEYS = ['url', 'state', 'viewport', 'engine'] as const;

const key = (p: IncompletePage): string => JSON.stringify(KEYS.map((k) => p[k]));

function compare(a: IncompletePage, b: IncompletePage): number {
  for (const k of KEYS) {
    if (a[k] < b[k]) return -1;
    if (a[k] > b[k]) return 1;
  }
  return 0;
}

/**
 * Page views engines reported as cut short (`ScanResult.incompletePages`, ADR 0026): one entry per
 * url, state, viewport and engine (the first one wins), sorted by them.
 */
export function orderIncompletePages(entries: Iterable<IncompletePage>): IncompletePage[] {
  const byKey = new Map<string, IncompletePage>();
  for (const entry of entries) if (!byKey.has(key(entry))) byKey.set(key(entry), entry);
  return [...byKey.values()].sort(compare);
}

/** `{ incompletePages }` to spread into a ScanResult, or `{}` when there are none. */
export const incompletePagesField = (
  entries: readonly IncompletePage[] | undefined,
): { incompletePages?: IncompletePage[] } =>
  entries?.length ? { incompletePages: orderIncompletePages(entries) } : {};
