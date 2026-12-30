import type { ExpectedPage, Finding } from '@clear-a11y/core';
import { siteTitlePass, type PageTitleView } from '../page-titles.js';
import { incomingLinkTitlePass, type PageLinksView } from '../incoming-link-titles.js';
import { repeatedBlockPass, type PageControlNames } from '../repeated-blocks.js';
import { linkDestinationPass } from '../link-destinations.js';
import { siteConsistencyPass, type PageConsistencyView } from '../consistency.js';
import { multipleWaysPass } from '../multiple-ways.js';
import { formJourneyPass, type PageFormView } from '../form-journey.js';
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
 * (`siteTitlePass`, `incomingLinkTitlePass`, `repeatedBlockPass`, `linkDestinationPass`,
 * `siteConsistencyPass`, `multipleWaysPass`, `formJourneyPass`) never see
 * two pages. This runs them on each page set, as if the set's pages were one scan in file order
 * (the order `collectScan` runs them in), and puts the findings back under the page each one is
 * reported on (findings the repeated-block and link-destination passes settle are dropped). `viewsByPage` holds
 * each page's title views (`PageScanResult.titleViews`), `namesByPage` its control names
 * (`PageScanResult.controlNames`) and `linksByPage` its links (`PageScanResult.pageLinks`), keyed
 * by page path, and `consistencyByPage` its links, buttons and navigations
 * (`PageScanResult.consistencyViews`), which the consistency and 2.4.5 passes read, and
 * `formsByPage` its forms (`PageScanResult.formViews`), which the journey pass (3.3.7, 3.3.4)
 * follows from page to page. Pages outside sets are untouched. Pure:
 * returns a new map.
 */
export function applySitePasses(
  byPage: ReadonlyMap<string, readonly Finding[]>,
  expected: readonly Pick<ExpectedPage, 'page'>[],
  viewsByPage: ReadonlyMap<string, readonly PageTitleView[]>,
  baseUrl: string,
  namesByPage: ReadonlyMap<string, readonly PageControlNames[]> = new Map(),
  linksByPage: ReadonlyMap<string, readonly PageLinksView[]> = new Map(),
  consistencyByPage: ReadonlyMap<string, readonly PageConsistencyView[]> = new Map(),
  formsByPage: ReadonlyMap<string, readonly PageFormView[]> = new Map(),
): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>([...byPage].map(([k, v]) => [k, [...v]]));
  for (const pages of pageSets(expected).values()) {
    const findings = pages.flatMap((p) => out.get(p) ?? []);
    const views = pages.flatMap((p) => viewsByPage.get(p) ?? []);
    const names = pages.flatMap((p) => namesByPage.get(p) ?? []);
    const links = pages.flatMap((p) => linksByPage.get(p) ?? []);
    const titled = incomingLinkTitlePass(siteTitlePass(findings, views), views, links);
    const bypassed = repeatedBlockPass(titled, names).findings;
    const linked = linkDestinationPass(bypassed, views).findings;
    const consistency = pages.flatMap((p) => consistencyByPage.get(p) ?? []);
    const forms = pages.flatMap((p) => formsByPage.get(p) ?? []);
    const passed = formJourneyPass(
      multipleWaysPass(siteConsistencyPass(linked, consistency), consistency),
      forms,
    );
    for (const p of pages) out.set(p, []);
    for (const f of passed) {
      const key = pagePathOf(f.page.url, baseUrl);
      out.set(key, [...(out.get(key) ?? []), f]);
    }
  }
  return out;
}

/**
 * Only the consistency and 2.4.5 passes (`siteConsistencyPass`, `multipleWaysPass`) on each page
 * set, for external sources whose page sets are pages of one site (W3C BAD's before/ and after/
 * folders), with the findings put back under the page each one is reported on. The other site passes are left out there: their
 * questions are about one site's titles and blocks, which the external lists don't score. Pure:
 * returns a new map.
 */
export function applyConsistencyPass(
  byPage: ReadonlyMap<string, readonly Finding[]>,
  expected: readonly Pick<ExpectedPage, 'page'>[],
  consistencyByPage: ReadonlyMap<string, readonly PageConsistencyView[]>,
  baseUrl: string,
): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>([...byPage].map(([k, v]) => [k, [...v]]));
  for (const pages of pageSets(expected).values()) {
    const views = pages.flatMap((p) => consistencyByPage.get(p) ?? []);
    const added = multipleWaysPass(siteConsistencyPass([], views), views);
    for (const f of added) {
      const key = pagePathOf(f.page.url, baseUrl);
      out.set(key, [...(out.get(key) ?? []), f]);
    }
  }
  return out;
}
