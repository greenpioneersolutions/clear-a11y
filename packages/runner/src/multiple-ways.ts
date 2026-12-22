import { createFinding, type Finding, type RuleMeta } from '@clear-a11y/core';
import { nameWords, sitesOf, type PageConsistencyView } from './consistency.js';
import { pageKey, RUNNER_ENGINE, shortPath } from './page-titles.js';

/**
 * 2.4.5 Multiple Ways across the pages of one scan (#119). "More than one way is available to
 * locate a Web page within a set of Web pages except where the Web Page is the result of, or a step
 * in, a process." One page can't show whether a set of pages offers two ways, so the runner judges
 * it after the last page, per site (origin), from what it read on each page for the consistency
 * pass (`readConsistencyView`: links, buttons and navigations, plus the markers read by
 * `readWayMarkers` in multiple-ways-page.ts).
 *
 * For each site, the pass takes the scanned pages that are not a step in, or the result of, a
 * process (`processStepOf`: `aria-current="step"`, "Step 2 of 4", a checkout, payment or
 * confirmation address or heading), and keeps the largest group of them that link to each other
 * (the "set"). When the set has at least `MIN_PAGES` pages, it looks for three ways to find a page:
 *
 * - a **navigation block** the pages share: at least `MIN_SHARED_LINKS` links to the same pages of
 *   the site on at least half of the set's pages (and at least two), wherever they are on the page;
 * - a **search**: a search landmark (`role="search"`, `<search>`), a search field, a form field
 *   named or labelled search, or a link or button named Search (a search dialog's opener);
 * - a link to a **site map, A–Z or site index** (by its name or address).
 *
 * When none of the set's pages has any of them, it asks one question for the site
 * (`at/multiple-ways-missing`, `needs-review`), on the set's page closest to the site root (on a
 * tie, the first scanned). Never a `violation`: links between related pages, a table of contents
 * or a home page that lists every page are ways too (Understanding 2.4.5, G125, G64, G185), and a
 * set where every page is linked from every page needs no second way; a person decides. The rule
 * id is under `at/` like the runner's other cross-page checks; it runs when engine-at runs.
 */

const UNDERSTANDING_245 = 'https://www.w3.org/WAI/WCAG22/Understanding/multiple-ways.html';

export const multipleWaysMissingRule: RuleMeta = {
  id: 'at/multiple-ways-missing',
  engine: RUNNER_ENGINE,
  wcag: ['2.4.5'],
  tier: 'needs-review',
  title: 'The pages of a site offer no navigation, search or site map',
  description:
    'The scanned pages of this site link to each other, but they share no navigation block, none has a search, and none links to a site map or A–Z index. When a page can be found only one way (by following a chain of links, for example), people who can’t use that way, or find it slow, have no other: a screen reader user may prefer a search, a person with a cognitive disability a site map, a keyboard user a short menu.',
  fix: 'Offer at least two ways to reach each page: a navigation menu repeated on every page, plus a search or a link to a site map (or an A–Z index). Pages that are steps in a process (checkout, a multi-step form) are exempt.',
};

/** Rules this module reports (registered through `allRules()`). */
export const multipleWaysRules: readonly RuleMeta[] = [multipleWaysMissingRule];

/** Linked, non-process pages of one site a scan needs before it judges 2.4.5. */
export const MIN_PAGES = 3;
/** Links to the same pages that make a shared navigation block. */
export const MIN_SHARED_LINKS = 3;
/** Pages and items kept in evidence. */
const EVIDENCE_ITEMS = 50;

/** What the page reader found on one page that bears on 2.4.5 (multiple-ways-page.ts). */
export interface PageWayMarkers {
  /** A search landmark or field (`role="search"`, `<search>`, a search input): its selector. */
  search?: string;
  /** Why the page looks like a step in a process (`aria-current="step"`, "Step 2 of 3"). */
  step?: string;
  /** `document.title`. */
  title: string;
  /** The first `<h1>` in `<main>`, else the first `<h1>`. */
  heading: string;
}

/** An address's path, lower case and cut to 300 characters; "" when it isn't an address. Pure. */
const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname.toLowerCase().slice(0, 300);
  } catch {
    return '';
  }
};

/** A path segment that names a step in, or the result of, a process. */
const PROCESS_PATH =
  /\/(?:checkout|check-out|payment|pay|order-confirmation|confirmation|confirm|thank-you|thankyou|thanks|step-?\d{1,2})(?:[/.?#_-]|$)/;
/** Words of a title or heading that name a step in, or the result of, a process. */
const PROCESS_WORDS =
  /\b(?:checkout|check out|payment|review your order|confirm your order|order (?:is )?(?:placed|confirmed|complete|received)|order confirmation|thank you)\b/;

/**
 * Why a page is a step in, or the result of, a process (2.4.5's exception), or undefined: the
 * page reader's marker (`aria-current="step"`, "Step 2 of 3"), a checkout, payment or confirmation
 * address, or a title or main heading that names one. Pure.
 */
export function processStepOf(view: Pick<PageConsistencyView, 'url' | 'ways'>): string | undefined {
  if (view.ways?.step) return view.ways.step;
  if (PROCESS_PATH.test(pathOf(view.url))) return `the address ${shortPath(view.url)}`;
  for (const [what, text] of [
    ['main heading', view.ways?.heading ?? ''],
    ['title', view.ways?.title ?? ''],
  ] as const) {
    if (PROCESS_WORDS.test(nameWords(text).join(' '))) return `the ${what} "${text}"`;
  }
  return undefined;
}

/** True for a link key that names a document (not a same-page fragment, email or phone link). */
const isDocument = (key: string): boolean =>
  !key.startsWith('#') && !key.startsWith('mailto:') && !key.startsWith('tel:');

/** The document a link key opens, without its fragment. Pure. */
const documentOf = (key: string): string => key.split('#')[0] ?? key;

const originOf = (url: string): string | undefined => {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

/** Every link on a page (controls and navigations) with its key and name. Pure. */
function linksOf(view: PageConsistencyView): { key: string; name: string; selector?: string }[] {
  return [
    ...view.controls.flatMap((c) =>
      c.key ? [{ key: c.key, name: c.name, selector: c.selector }] : [],
    ),
    ...view.navs.flatMap((n) => n.links),
  ];
}

/** The documents of the page's own site a page links to (`documentKey`, no fragment). Pure. */
export function siteLinksOf(view: PageConsistencyView): Set<string> {
  const origin = originOf(view.url);
  const out = new Set<string>();
  for (const { key } of linksOf(view)) {
    if (!isDocument(key)) continue;
    const doc = documentOf(key);
    if (originOf(doc) === origin) out.add(doc);
  }
  return out;
}

/** A name that names a site map or index ("Site map", "Sitemap", "A–Z", "A to Z", "Site index"). */
const SITE_MAP_WORDS =
  /\b(?:sitemap|site map|a z|a to z|site index|subject index|index of|all pages|site contents)\b/;
/** A path segment that names a site map or A–Z index (not an XML sitemap for crawlers). */
const SITE_MAP_PATH =
  /\/(?:sitemap|site-map|site_map|a-z|atoz|a-to-z|az|a-z-index|index-a-z)(?:[/?#-]|\.html?|$)/;

/** True when a link goes to a site map or A–Z index, by its name or address. Pure. */
export function isSiteMapLink(link: { key: string; name: string }): boolean {
  if (SITE_MAP_WORDS.test(nameWords(link.name).join(' '))) return true;
  return isDocument(link.key) && SITE_MAP_PATH.test(pathOf(link.key));
}

/** A name that names a search ("Search", "Search the site"). */
const SEARCH_WORDS = /\bsearch\b/;
/** A path segment that names a search page. */
const SEARCH_PATH = /\/(?:search|zoeken|suche|recherche|buscar)(?:[/?#.-]|$)/;

/**
 * Where a page offers a search, or undefined: the page reader's search landmark or field, a link
 * or button named Search (it may open a search dialog), or a link to a search page. Pure.
 */
export function searchOf(view: PageConsistencyView): string | undefined {
  if (view.ways?.search) return view.ways.search;
  for (const c of view.controls) {
    if (SEARCH_WORDS.test(nameWords(c.name).join(' '))) return c.selector;
    if (c.key && isDocument(c.key) && SEARCH_PATH.test(pathOf(c.key))) return c.selector;
  }
  return undefined;
}

/**
 * The largest group of pages that link to each other (a link either way joins two pages), in scan
 * order; on a tie, the group of the earliest page. Pure.
 */
export function linkedSet(pages: readonly PageConsistencyView[]): PageConsistencyView[] {
  const byKey = new Map(pages.map((p, i) => [pageKey(p.url), i]));
  const parent = pages.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    return r;
  };
  pages.forEach((page, i) => {
    for (const doc of siteLinksOf(page)) {
      const j = byKey.get(pageKey(doc));
      if (j === undefined || j === i) continue;
      const a = find(i);
      const b = find(j);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  });
  const groups = new Map<number, PageConsistencyView[]>();
  pages.forEach((page, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), page]);
  });
  let best: PageConsistencyView[] = [];
  for (const group of groups.values()) if (group.length > best.length) best = group;
  return best.length > 1 ? best : [];
}

/**
 * The documents linked from at least half the pages of the set (and from at least two), in the
 * order first seen: a navigation block the pages share, wherever it is on the page. Pure.
 */
export function sharedLinks(pages: readonly PageConsistencyView[]): string[] {
  const need = Math.max(2, Math.ceil(pages.length / 2));
  const count = new Map<string, number>();
  for (const page of pages)
    for (const doc of siteLinksOf(page)) count.set(doc, (count.get(doc) ?? 0) + 1);
  return [...count].filter(([, n]) => n >= need).map(([doc]) => doc);
}

/** What the pass found on a set of pages: the ways, each with where it was found. */
export interface WaysFound {
  shared: string[];
  search?: { url: string; selector: string };
  siteMap?: { url: string; selector?: string; href: string };
}

/** The ways a set of pages offers to find its pages. Pure. */
export function waysOf(pages: readonly PageConsistencyView[]): WaysFound {
  const found: WaysFound = { shared: sharedLinks(pages) };
  for (const page of pages) {
    const search = searchOf(page);
    if (search && !found.search) found.search = { url: page.url, selector: search };
    const map = linksOf(page).find(isSiteMapLink);
    if (map && !found.siteMap)
      found.siteMap = {
        url: page.url,
        href: map.key,
        ...(map.selector ? { selector: map.selector } : {}),
      };
  }
  return found;
}

/** Path segments of an address, for finding the page closest to the site root. */
const depthOf = (url: string): number =>
  pathOf(url)
    .replace(/\/(?:index|default)\.(?:html?|php|aspx?)$/, '/')
    .split('/')
    .filter(Boolean).length;

/**
 * The page of the set closest to the site root (`/help/` before `/help/delivery`); on a tie, the
 * first scanned. Pure.
 */
export function homeOf(pages: readonly PageConsistencyView[]): PageConsistencyView | undefined {
  let best: PageConsistencyView | undefined;
  for (const page of pages) if (!best || depthOf(page.url) < depthOf(best.url)) best = page;
  return best;
}

/** What the question says was looked for. */
export const LOOKED_FOR = [
  `a navigation block the pages share (${MIN_SHARED_LINKS} or more links to the same pages on at least half of them)`,
  'a search (a search landmark or field, or a link or button named Search)',
  'a link to a site map, A–Z or site index',
];

/** The question for a set of pages with no second way. Pure. */
export function multipleWaysFinding(
  set: readonly PageConsistencyView[],
  exempt: readonly { url: string; reason: string }[],
  shared: readonly string[],
): Finding {
  const home = homeOf(set) as PageConsistencyView;
  const n = set.length;
  const listed = set
    .slice(0, 5)
    .map((p) => shortPath(p.url))
    .join(', ');
  const more = n > 5 ? ` and ${n - 5} more` : '';
  return createFinding({
    ruleId: multipleWaysMissingRule.id,
    wcag: multipleWaysMissingRule.wcag,
    tier: multipleWaysMissingRule.tier,
    confidence: 0.5,
    engine: RUNNER_ENGINE,
    page: { url: home.url, state: 'default', viewport: home.viewport },
    target: { selector: 'html' },
    message: `The ${n} scanned pages of this site (${listed}${more}) link to each other, but they share no navigation block, none has a search, and none links to a site map or A–Z index. If following these links is the only way to find a page, people who can't use that way have no other (${UNDERSTANDING_245}).`,
    question: `The ${n} scanned pages of this site link to each other, but show no shared navigation menu, search or site map. Can each page of the site be found in at least two ways (for example a menu and a search, or links between related pages and a site map)?`,
    fix: multipleWaysMissingRule.fix,
    evidence: {
      data: {
        pages: set.slice(0, EVIDENCE_ITEMS).map((p) => p.url),
        lookedFor: LOOKED_FOR,
        sharedLinks: shared.slice(0, EVIDENCE_ITEMS),
        minPages: MIN_PAGES,
        ...(exempt.length ? { processPages: exempt.slice(0, EVIDENCE_ITEMS) } : {}),
      },
    },
  });
}

/**
 * The 2.4.5 question for each site of a scan (see the module comment), or nothing for a site
 * whose pages offer a way. Pure.
 */
export function multipleWaysFindings(views: readonly PageConsistencyView[]): Finding[] {
  const out: Finding[] = [];
  for (const site of sitesOf(views)) {
    const exempt: { url: string; reason: string }[] = [];
    const pages = site.filter((page) => {
      const reason = processStepOf(page);
      if (reason) exempt.push({ url: page.url, reason });
      return !reason;
    });
    const set = linkedSet(pages);
    if (set.length < MIN_PAGES) continue;
    const ways = waysOf(set);
    if (ways.shared.length >= MIN_SHARED_LINKS || ways.search || ways.siteMap) continue;
    out.push(multipleWaysFinding(set, exempt, ways.shared));
  }
  return out;
}

/**
 * The 2.4.5 pass after every page of a scan: `findings` unchanged, then one question per site
 * whose linked pages offer no navigation block, search or site map. A scan of fewer than
 * `MIN_PAGES` linked pages of one site adds nothing. Pure.
 */
export function multipleWaysPass(
  findings: readonly Finding[],
  views: readonly PageConsistencyView[],
): Finding[] {
  return [...findings, ...multipleWaysFindings(views)];
}
