import { createHmac } from 'node:crypto';
import type { ScanResult } from '@clear-a11y/core';

/**
 * Identity of one scanned page: viewport, state and origin plus path. Query and fragment are
 * dropped so session ids and tokens in them never reach a hash input, and a page that only differs
 * by query string counts once.
 */
export function pageKey(url: string, state: string, viewport: string): string {
  let location: string;
  try {
    const u = new URL(url);
    location = `${u.origin}${u.pathname}`;
  } catch {
    location = url.split('#')[0]?.split('?')[0] ?? url;
  }
  return `${viewport} ${state} ${location}`;
}

/** HMAC-SHA256 of the page key with the organization's salt, as the first 32 hex characters. */
export function hashPage(salt: string, key: string): string {
  return createHmac('sha256', salt).update(key).digest('hex').slice(0, 32);
}

/**
 * Keys of every url x state x viewport that was scanned cleanly: pages that failed to load are
 * out, and so is any key an engine reported an error on. Deduplicated and sorted.
 */
export function coveredPageKeys(result: Pick<ScanResult, 'pages' | 'errors'>): string[] {
  const failed = new Set(result.errors.map((e) => pageKey(e.url, e.state, e.viewport)));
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
