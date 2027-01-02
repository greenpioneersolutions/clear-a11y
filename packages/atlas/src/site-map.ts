import type { CoverageStatus, CoverageSummary, CoverageView } from '@clear-a11y/core';

/**
 * The site map (RFC 0003, delivery step 4): every known page of a site, scanned or not, with the
 * coverage map's statuses (RFC 0002) per page view, and a tree by URL path with folder totals.
 * Nothing here produces findings or changes tiers.
 */

/** How a page got into Atlas: found by discovery, or first seen in a scan. */
export type DiscoveredBy = 'sitemap' | 'crawl' | 'link' | 'scan';

/** The discovery methods `addPages` accepts (runner's `discoverPages`, run by the CLI or server). */
export const ADD_PAGES_SOURCES = ['sitemap', 'crawl', 'link'] as const;
export type AddPagesSource = (typeof ADD_PAGES_SOURCES)[number];

/** The most URLs one `addPages` call takes. */
export const MAX_ADD_PAGES = 50_000;

export interface TierCounts {
  violation: number;
  likely: number;
  needsReview: number;
}

/** One page of a site map. */
export interface SiteMapPage {
  /** Normalized URL (`normalizeUrl`). */
  url: string;
  /** The URL's path and query, without the origin (`/shop?page=2`). */
  path: string;
  discoveredBy: DiscoveredBy;
  firstSeen: string;
  lastScanned?: string;
  /** No scan has stored a view of this page: only discovery knows it. */
  neverScanned: boolean;
  /**
   * First seen in a scan, while discovery (a sitemap or a crawl) found other pages of the site but
   * not this one: nothing links to it, or the sitemap is out of date.
   */
  orphan: boolean;
  /** Each page view with its status, in viewport order, `default` state first. */
  views: CoverageView[];
  /** Open findings by tier (`finding_status`). */
  open: TierCounts;
  /** Findings a later scan couldn't prove fixed. */
  notRechecked: number;
}

export interface SiteMapSummary extends CoverageSummary {
  /** Pages no scan has looked at. */
  neverScanned: number;
  orphans: number;
}

export interface SiteMap {
  site: {
    origin: string;
    displayName: string;
    /** The site's own maximum scan age in days, or null for the default (90). */
    maxAgeDays: number | null;
  };
  /** The maximum scan age this map used, in days: the option, the site's setting, or 90. */
  maxAgeDays: number;
  summary: SiteMapSummary;
  /** Sorted by URL. */
  pages: SiteMapPage[];
  tree: SiteTreeFolder;
}

export interface SiteMapOptions {
  /** The time to measure scan age against. */
  now: Date;
  /** Overrides the site's maximum scan age, in days. */
  maxAgeDays?: number;
}

/** What the tree builder reads of a page. */
export type SiteTreeInput = Pick<SiteMapPage, 'url' | 'neverScanned' | 'views' | 'open'>;

/** Totals of a folder: every page under it, at any depth. */
export interface SiteTreeTotals {
  pages: number;
  neverScanned: number;
  /** Page views by status. */
  views: Record<CoverageStatus, number>;
  /** Open findings by tier. */
  open: TierCounts;
}

export interface SiteTreeFolder<P extends SiteTreeInput = SiteMapPage> {
  kind: 'folder';
  /** The path segment (`shop`); empty for the root. */
  name: string;
  /** `/` for the root, else `/shop/shoes/`. */
  path: string;
  totals: SiteTreeTotals;
  children: SiteTreeNode<P>[];
}

export interface SiteTreePage<P extends SiteTreeInput = SiteMapPage> {
  kind: 'page';
  /** The last path segment and the query (`shoes`, `shoes?page=2`); `/` for the home page. */
  name: string;
  page: P;
}

export type SiteTreeNode<P extends SiteTreeInput = SiteMapPage> =
  SiteTreeFolder<P> | SiteTreePage<P>;

/** The path and query of a URL (`/shop?page=2`), or the value itself when it isn't a URL. */
export function pagePath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

/** Path segments and query of a URL, split by hand (no regex on URL input). */
function splitUrl(url: string): { segments: string[]; search: string } | undefined {
  try {
    const u = new URL(url);
    return { segments: u.pathname.split('/').filter((s) => s !== ''), search: u.search };
  } catch {
    return undefined;
  }
}

const emptyTotals = (): SiteTreeTotals => ({
  pages: 0,
  neverScanned: 0,
  views: { covered: 0, partial: 0, stale: 0, 'not-scanned': 0 },
  open: { violation: 0, likely: 0, needsReview: 0 },
});

function addPage(totals: SiteTreeTotals, page: SiteTreeInput): void {
  totals.pages++;
  if (page.neverScanned) totals.neverScanned++;
  for (const view of page.views) totals.views[view.status]++;
  totals.open.violation += page.open.violation;
  totals.open.likely += page.open.likely;
  totals.open.needsReview += page.open.needsReview;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareNodes<P extends SiteTreeInput>(a: SiteTreeNode<P>, b: SiteTreeNode<P>): number {
  const byName = compare(a.name, b.name);
  if (byName !== 0) return byName;
  // A page sits just above the folder of the same name (`/shop`, then `/shop/…`).
  if (a.kind !== b.kind) return a.kind === 'page' ? -1 : 1;
  return a.kind === 'page' && b.kind === 'page' ? compare(a.page.url, b.page.url) : 0;
}

/**
 * Nests pages by URL path into folders, for the site map's tree table. Each page is a leaf in the
 * folder of its parent path: `/shop/shoes` is the page `shoes` in folder `/shop/`, and `/shop` is
 * the page `shop` in the root, just above the folder `shop`. The home page is the root's page `/`.
 * Each folder's totals count every page under it. Children are sorted by segment.
 *
 * Iterative, so a very deep path can't overflow the stack.
 */
export function buildSiteTree<P extends SiteTreeInput>(pages: readonly P[]): SiteTreeFolder<P> {
  const root: SiteTreeFolder<P> = {
    kind: 'folder',
    name: '',
    path: '/',
    totals: emptyTotals(),
    children: [],
  };
  const subfolders = new Map<SiteTreeFolder<P>, Map<string, SiteTreeFolder<P>>>();
  for (const page of pages) {
    const split = splitUrl(page.url);
    const segments = split?.segments ?? [];
    let folder = root;
    addPage(folder.totals, page);
    for (let i = 0; i < segments.length - 1; i++) {
      const name = segments[i] as string;
      let children = subfolders.get(folder);
      if (!children) {
        children = new Map();
        subfolders.set(folder, children);
      }
      let next = children.get(name);
      if (!next) {
        next = {
          kind: 'folder',
          name,
          path: `${folder.path}${name}/`,
          totals: emptyTotals(),
          children: [],
        };
        children.set(name, next);
        folder.children.push(next);
      }
      folder = next;
      addPage(folder.totals, page);
    }
    // A value that isn't a URL (never expected here) is a page of the root named as it is.
    const search = split?.search ?? '';
    const last = segments.at(-1);
    const name = !split ? page.url : last === undefined ? `/${search}` : `${last}${search}`;
    folder.children.push({ kind: 'page', name, page });
  }
  const stack: SiteTreeFolder<P>[] = [root];
  for (let folder = stack.pop(); folder; folder = stack.pop()) {
    folder.children.sort(compareNodes);
    for (const child of folder.children) if (child.kind === 'folder') stack.push(child);
  }
  return root;
}
