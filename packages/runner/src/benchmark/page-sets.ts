import type { ExpectedPage, Finding } from '@clear-a11y/core';
import { siteTitlePass, type PageTitleView } from '../page-titles.js';
import { incomingLinkTitlePass, type PageLinksView } from '../incoming-link-titles.js';
import { repeatedBlockPass, type PageControlNames } from '../repeated-blocks.js';
import { linkDestinationPass } from '../link-destinations.js';
import { pagePathOf } from './match.js';

/**
 * Fixture page sets: pages that live in a folder inside an area (`wcag/3-2-3-consistent-navigation/
 * index.html`, `at/page-title-duplicate/delivery.html`) are one small site. Flat area pages
 * (`at/page-title-default.html`) are not in a set. Keyed by folder, pages in the given order. Pure.
 */
export function pageSets(expected: readonly Pick<ExpectedPage, 'page'>[]): Map<string, string[]> {
  const sets = new Map<string, string[]>();
  for (const { page } of expected) {
    const parts = page.split('/');
    if (parts.length < 3) continue;
    const dir = parts.slice(0, -1).join('/');
    sets.set(dir, [...(sets.get(dir) ?? []), page]);
  }
  return sets;
}

/**
 * The benchmark scans fixture pages one at a time, so the checks that compare a scan's pages
 * (`siteTitlePass`, `incomingLinkTitlePass`, `repeatedBlockPass`, `linkDestinationPass`) never see
 * two pages. This runs them on each page set, as if the set's pages were one scan in file order
 * (the order `collectScan` runs them in), and puts the findings back under the page each one is
 * reported on (findings the repeated-block and link-destination passes settle are dropped). `viewsByPage` holds
 * each page's title views (`PageScanResult.titleViews`), `namesByPage` its control names
 * (`PageScanResult.controlNames`) and `linksByPage` its links (`PageScanResult.pageLinks`), keyed
 * by page path. Pages outside sets are untouched. Pure:
 * returns a new map.
 */
export function applySitePasses(
  byPage: ReadonlyMap<string, readonly Finding[]>,
  expected: readonly Pick<ExpectedPage, 'page'>[],
  viewsByPage: ReadonlyMap<string, readonly PageTitleView[]>,
  baseUrl: string,
  namesByPage: ReadonlyMap<string, readonly PageControlNames[]> = new Map(),
  linksByPage: ReadonlyMap<string, readonly PageLinksView[]> = new Map(),
): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>([...byPage].map(([k, v]) => [k, [...v]]));
  for (const pages of pageSets(expected).values()) {
    const findings = pages.flatMap((p) => out.get(p) ?? []);
    const views = pages.flatMap((p) => viewsByPage.get(p) ?? []);
    const names = pages.flatMap((p) => namesByPage.get(p) ?? []);
    const links = pages.flatMap((p) => linksByPage.get(p) ?? []);
    const titled = incomingLinkTitlePass(siteTitlePass(findings, views), views, links);
    const bypassed = repeatedBlockPass(titled, names).findings;
    const passed = linkDestinationPass(bypassed, views).findings;
    for (const p of pages) out.set(p, []);
    for (const f of passed) {
      const key = pagePathOf(f.page.url, baseUrl);
      out.set(key, [...(out.get(key) ?? []), f]);
    }
  }
  return out;
}
