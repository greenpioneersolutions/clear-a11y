import { createFinding, type Finding, type RuleMeta } from '@clear-a11y/core';

/**
 * Page titles compared across the pages and routes of one scan (2.4.2, #203 items 3 and 5). One
 * page view can't tell whether its title is shared with other pages or goes stale on a route
 * change, so these checks live in the runner, which sees every page. Their findings name the
 * runner as their engine (`RUNNER_ENGINE`); the rule ids stay under `at/`, next to engine-at's
 * one-page title rules, because that is the name users see. They run when engine-at does.
 */

/** The engine name on findings the runner itself produces (the site pass, the route step). */
export const RUNNER_ENGINE = 'runner';

export const pageTitleDuplicateRule: RuleMeta = {
  id: 'at/page-title-duplicate',
  engine: RUNNER_ENGINE,
  wcag: ['2.4.2'],
  tier: 'needs-review',
  title: 'Different pages share one title',
  description:
    "Two or more pages of the scan, at different addresses and with different main headings or content, have the same title. Screen readers announce the title first, and it is what people see in browser tabs, history and bookmarks, so pages that share a title sound and look the same and people can't tell which page they reached.",
  fix: 'Give each page a title that starts with what that page is, then the site name: if the main heading is "Delivery", use `<title>Delivery – Northwind Gardens</title>`. Pages built from one template still need their own titles; set the title from the page\'s heading or data.',
};

export const pageTitleRouteUnchangedRule: RuleMeta = {
  id: 'at/page-title-route-unchanged',
  engine: RUNNER_ENGINE,
  wcag: ['2.4.2'],
  tier: 'likely',
  title: 'Title stays the same when a single-page app changes route',
  description:
    'Following a link in a single-page app changed the address and the main heading without loading a new document, but the title stayed the same. The browser tab, history and the title screen readers announce still name the page people came from.',
  fix: "Set the title on every route change, from the new view's heading plus the site name: in React with `<title>` (React 19) or `document.title` in an effect, in Next.js with `metadata` or `generateMetadata`, in Angular with a `title` on each route (or the `Title` service), and in Vue Router in `router.afterEach`.",
};

/** Rules this module reports (registered through `allRules()`). */
export const pageTitleSiteRules: readonly RuleMeta[] = [
  pageTitleDuplicateRule,
  pageTitleRouteUnchangedRule,
];

/**
 * Per-page title questions that collapse into one finding when several pages share the title:
 * the same cause (one template, one router) gives the same answer everywhere. Keyed by the
 * evidence field that holds the title the rule judged.
 */
export const COLLAPSIBLE_TITLE_RULES: Readonly<Record<string, string>> = {
  'at/page-title-site-name-only': 'title',
  'at/page-title-multiple': 'used',
  'at/page-title-route-unchanged': 'title',
};

/** Pages named in a site-level message or question; the rest are counted. */
const LISTED_PAGES = 5;
/** Pages kept in a site-level finding's evidence. */
const EVIDENCE_PAGES = 50;

/** What the runner read from one page's default state, once per page (first viewport). */
export interface PageTitleView {
  url: string;
  viewport: string;
  /** `document.title`. */
  title: string;
  /** The page's main heading: the first `<h1>` in `<main>`, else the first `<h1>`. */
  heading?: string;
  /** A short hash of the start of the main content's text, to tell pages apart without a heading. */
  contentKey?: string;
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Titles and headings compared without case, width variants or extra spaces. Pure. */
export function normalizeTitle(title: string): string {
  return collapse(title.normalize('NFKC')).toLowerCase();
}

/** Text quoted in a message, cut to `max` characters. Pure. */
export const quote = (s: string, max = 80): string => {
  const t = collapse(s);
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};

const INDEX_FILE = /\/(?:index|default)\.(?:html?|php|aspx?)$/i;

/**
 * The page an address shows, for comparing pages: origin and path, without the query string or
 * fragment (`/list?page=2` and `/list#top` are the list page), a trailing slash or an index file
 * name (`/help/`, `/help/index.html` and `/help` are one page). Pure.
 */
export function pageKey(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  let path = u.pathname.replace(INDEX_FILE, '/');
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return `${u.origin}${path}`;
}

/** The path of an address, for messages ("/help/delivery"); the address itself if it isn't one. */
export function shortPath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

const listPages = (urls: readonly string[]) => {
  const shown = urls.slice(0, LISTED_PAGES).map(shortPath).join(', ');
  const more = urls.length - LISTED_PAGES;
  return more > 0 ? `${shown} and ${more} more` : shown;
};

/** Pages of a scan that share one title. */
export interface DuplicateTitleGroup {
  /** The title as the first page has it. */
  title: string;
  /** One view per page (by `pageKey`), in scan order. */
  pages: PageTitleView[];
}

const contentOf = (v: PageTitleView) =>
  `${v.heading ? normalizeTitle(v.heading) : ''}\u0000${v.contentKey ?? ''}`;

/**
 * Groups pages by title. A group is reported when it has at least two different pages (by
 * `pageKey`, so addresses that differ only by query string or fragment are one page) and their
 * main heading or content differs: the same content at two addresses is one page with two
 * addresses, not two pages with one title. Empty titles are left to `static/document-title`.
 * Views come in scan order; the first view of a page wins. Pure.
 */
export function duplicateTitleGroups(views: readonly PageTitleView[]): DuplicateTitleGroup[] {
  const byTitle = new Map<string, Map<string, PageTitleView>>();
  for (const view of views) {
    const title = normalizeTitle(view.title);
    if (!title) continue;
    const pages = byTitle.get(title) ?? new Map<string, PageTitleView>();
    byTitle.set(title, pages);
    const key = pageKey(view.url);
    if (!pages.has(key)) pages.set(key, view);
  }
  const groups: DuplicateTitleGroup[] = [];
  for (const pages of byTitle.values()) {
    const list = [...pages.values()];
    if (list.length < 2) continue;
    if (new Set(list.map(contentOf)).size < 2) continue;
    groups.push({ title: collapse(list[0]?.title ?? ''), pages: list });
  }
  return groups;
}

/** One `at/page-title-duplicate` finding for a group, on its first page. Pure. */
export function duplicateTitleFinding(group: DuplicateTitleGroup): Finding {
  const [first] = group.pages;
  if (!first) throw new Error('a duplicate-title group has at least two pages');
  const urls = group.pages.map((p) => p.url);
  const headings = group.pages.filter((p) => p.heading).map((p) => quote(p.heading ?? '', 40));
  const title = quote(group.title);
  return createFinding({
    ruleId: pageTitleDuplicateRule.id,
    wcag: pageTitleDuplicateRule.wcag,
    tier: pageTitleDuplicateRule.tier,
    confidence: 0.5,
    engine: RUNNER_ENGINE,
    page: { url: first.url, state: 'default', viewport: first.viewport },
    target: { selector: 'title' },
    message: `${group.pages.length} different pages have the same title, ${title}: ${listPages(urls)}.${headings.length ? ` Their main headings differ (${headings.slice(0, LISTED_PAGES).join(', ')}).` : ''} Screen readers announce the title first, and it is what people see in browser tabs and history, so these pages sound and look the same.`,
    question: `${group.pages.length} pages are all titled ${title}: ${listPages(urls)}. Does that title say what each of them is, so someone could tell them apart?`,
    fix: first.heading
      ? `${pageTitleDuplicateRule.fix} Here the first page's heading suggests something like "${collapse(first.heading)}" followed by the site name.`
      : pageTitleDuplicateRule.fix,
    evidence: {
      html: `<title>${collapse(group.title)}</title>`,
      data: {
        title: group.title,
        pageCount: group.pages.length,
        pages: group.pages.slice(0, EVIDENCE_PAGES).map((p) => ({
          url: p.url,
          ...(p.heading ? { heading: collapse(p.heading) } : {}),
        })),
      },
    },
  });
}

const titleOf = (f: Finding): string | undefined => {
  const field = COLLAPSIBLE_TITLE_RULES[f.ruleId];
  const value = field ? f.evidence.data?.[field] : undefined;
  return typeof value === 'string' && value.trim() ? value : undefined;
};

/**
 * One question per site (#203 item 5): findings of a collapsible title rule
 * (`COLLAPSIBLE_TITLE_RULES`) that judge the same title, in the same state and viewport, on
 * different pages share a cause, so they become one finding on the first of those pages (in
 * `pageOrder`, the scan order; else the order given). Its message and question name every page,
 * and `evidence.data.pages` lists them. Findings on one page only, and every other finding, pass
 * through unchanged. Pure.
 */
export function collapseTitleQuestions(
  findings: readonly Finding[],
  pageOrder: readonly string[] = [],
): Finding[] {
  const rank = new Map(pageOrder.map((u, i) => [pageKey(u), i] as const));
  const orderOf = (f: Finding) => rank.get(pageKey(f.page.url)) ?? Number.MAX_SAFE_INTEGER;
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    const title = titleOf(f);
    if (title === undefined) continue;
    const key = [f.ruleId, normalizeTitle(title), f.page.state, f.page.viewport].join('\u0000');
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const replace = new Map<Finding, Finding | undefined>();
  for (const members of groups.values()) {
    const byPage = new Map<string, Finding>();
    const sorted = [...members].sort((a, b) => orderOf(a) - orderOf(b));
    for (const f of sorted)
      if (!byPage.has(pageKey(f.page.url))) byPage.set(pageKey(f.page.url), f);
    if (byPage.size < 2) continue;
    const [rep] = byPage.values();
    if (!rep) continue;
    const urls = [...byPage.values()].map((f) => f.page.url);
    const title = quote(titleOf(rep) ?? '');
    const merged: Finding = {
      ...rep,
      confidence: Math.max(...members.map((f) => f.confidence)),
      message: `${rep.message} The same applies to ${urls.length} pages titled ${title}: ${listPages(urls)}.`,
      ...(rep.question
        ? {
            question: `${urls.length} pages are titled ${title}: ${listPages(urls)}. Does that title say what each of them is, so someone could tell them apart?`,
          }
        : {}),
      evidence: {
        ...rep.evidence,
        data: {
          ...rep.evidence.data,
          pageCount: urls.length,
          pages: urls.slice(0, EVIDENCE_PAGES),
        },
      },
    };
    for (const f of members) replace.set(f, undefined);
    replace.set(rep, merged);
  }
  const out: Finding[] = [];
  for (const f of findings) {
    if (!replace.has(f)) out.push(f);
    else {
      const merged = replace.get(f);
      if (merged) out.push(merged);
    }
  }
  return out;
}

/**
 * Findings that already name the cause of a shared title, so it needs no duplicate-title question:
 * the site name on every inner page, or a router that never sets the title.
 */
const COVERS_SHARED_TITLE: ReadonlySet<string> = new Set([
  'at/page-title-site-name-only',
  pageTitleRouteUnchangedRule.id,
]);

/**
 * The site-level title pass after every page of a scan: one `at/page-title-duplicate` question per
 * shared title, then the per-page title findings collapsed per shared title. A shared title that
 * `at/page-title-site-name-only` or `at/page-title-route-unchanged` already reports (the site name
 * on every page, a router that never sets the title) gets no duplicate-title question: the
 * collapsed finding names the pages. Pure.
 */
export function siteTitlePass(
  findings: readonly Finding[],
  views: readonly PageTitleView[],
): Finding[] {
  const covered = new Set(
    findings
      .filter((f) => COVERS_SHARED_TITLE.has(f.ruleId))
      .map((f) => titleOf(f))
      .filter((t): t is string => t !== undefined)
      .map(normalizeTitle),
  );
  const duplicates = duplicateTitleGroups(views)
    .filter((g) => !covered.has(normalizeTitle(g.title)))
    .map(duplicateTitleFinding);
  return collapseTitleQuestions(
    [...findings, ...duplicates],
    views.map((v) => v.url),
  );
}

/** How an address changed: a new path, a new hash route (`#/orders`), or no route change. Pure. */
export function routeChange(from: string, to: string): 'path' | 'hash' | undefined {
  let a: URL;
  let b: URL;
  try {
    a = new URL(from);
    b = new URL(to);
  } catch {
    return undefined;
  }
  if (a.origin !== b.origin) return undefined;
  if (pageKey(a.href) !== pageKey(b.href)) return 'path';
  const isRoute = (hash: string) => hash.startsWith('#/') || hash.startsWith('#!/');
  if (a.hash !== b.hash && isRoute(b.hash)) return 'hash';
  return undefined;
}

/** A page view before and after following a link without a document load. */
export interface RouteView {
  url: string;
  title: string;
  heading?: string;
}

/**
 * True when a client-side navigation went to another route (path or hash route), showed another
 * main heading, and left the title as it was. Without a heading on both sides the new view can't
 * be told apart from the old one (a filter, a tab), so it is not reported. Pure.
 */
export function isStaleRouteTitle(before: RouteView, after: RouteView): boolean {
  if (!routeChange(before.url, after.url)) return false;
  const title = normalizeTitle(before.title);
  if (!title || title !== normalizeTitle(after.title)) return false;
  if (!before.heading || !after.heading) return false;
  return normalizeTitle(before.heading) !== normalizeTitle(after.heading);
}
