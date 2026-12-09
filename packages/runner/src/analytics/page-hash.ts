import { createHmac } from 'node:crypto';
import type { ScanResult } from '@clear-a11y/core';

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
 * Keys of every url x state x viewport that was scanned cleanly: pages that failed to load are
 * out, and so is any key an engine reported an error on or an engine's time budget cut short
 * (`incompletePages`, ADR 0026). Deduplicated and sorted.
 */
export function coveredPageKeys(
  result: Pick<ScanResult, 'pages' | 'errors' | 'incompletePages'>,
): string[] {
  const failed = new Set(
    [...result.errors, ...(result.incompletePages ?? [])].map((e) =>
      pageKey(e.url, e.state, e.viewport),
    ),
  );
  const keys = new Set<string>();
  for (const page of result.pages) {
    if (page.error) continue;
    for (const state of page.states) {
      const key = pageKey(page.url, state, page.viewport);
      if (!failed.has(key)) keys.add(key);
    }
  }
  return [...keys].sort();
}
