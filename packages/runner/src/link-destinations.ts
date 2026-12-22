import type { Finding, PassRecord, ResolvedFinding } from '@clear-a11y/core';
import {
  normalizeTitle,
  quote,
  RUNNER_ENGINE,
  shortPath,
  type PageTitleView,
} from './page-titles.js';

/**
 * Link destinations as evidence (2.4.4, #195 item 5 and lead 1). engine-at sees one page, so it
 * can't tell whether two links with the same name and context open pages that serve one purpose
 * (ACT fd3a94 passes some that do), and it can't say what a vague link opens. The runner sees
 * every page of a scan: it already reads each page's title and main heading once (the title
 * views of `siteTitlePass`), and after the last page it looks up each link finding's
 * destinations among them. Only pages the scan visited are used: nothing extra is fetched, so the
 * scan stays inside the user's target list.
 *
 * - `at/link-same-name-different-destination` (`needs-review`): when the scan visited every
 *   destination and they are one page (same main heading, same title, and the same content where
 *   both pages have a content hash), the links do serve one purpose, so the question is dropped and
 *   listed as resolved with the pages compared. When every destination has its own main heading,
 *   the question stays a question (the pages could still serve one purpose) but names the headings.
 * - Every link finding (`at/link-same-name-different-destination`, `at/link-text-generic`,
 *   `at/link-purpose-unclear`) whose destinations the scan visited gets them in its evidence
 *   (`destinationPages`: address, title, main heading) and a link text suggested from them in its fix.
 *
 * Findings keep engine-at as their engine: the runner adds evidence, it doesn't make them. Tiers
 * never go up, and only `needs-review` findings are ever dropped. Resolved records name the runner.
 */

/** The rule whose question this pass can settle. */
export const LINK_SAME_NAME = 'at/link-same-name-different-destination';
/** Rules whose findings list their destinations in `evidence.data.destinations`. */
const GROUP_RULES: ReadonlySet<string> = new Set([LINK_SAME_NAME, 'at/link-text-generic']);
/** The rule whose findings name one destination in `evidence.data.destination`. */
export const LINK_PURPOSE_UNCLEAR = 'at/link-purpose-unclear';

/** Confidence of a same-name question whose destinations have their own headings. */
export const DIFFERENT_PAGES_CONFIDENCE = 0.7;
/** Characters of a destination's title or heading kept in evidence. */
const TEXT_CHARS = 150;
/** Destinations named in a message or suggestion; evidence keeps them all (the engine caps them). */
const LISTED = 5;

/** Query parameters that track a click and don't change the page (as engine-at ignores them). */
const TRACKING_PARAM = /^(?:utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl|yclid)$/i;
const INDEX_FILE = /\/(?:index|default)\.(?:html?|php|aspx?)$/i;

/** The path without trailing slashes, "/" kept for the root. One pass, no regex. Pure. */
const trimTrailingSlashes = (path: string): string => {
  let end = path.length;
  while (end > 1 && path.charCodeAt(end - 1) === 47) end--;
  return path.slice(0, end);
};

/**
 * The document an address opens, for looking a link's destination up among the scanned pages:
 * lower-case host, no index file name or trailing slash, no tracking parameters, other parameters
 * sorted, no fragment (a fragment is a place in the document, not another document). The same
 * normalization engine-at applies to destinations, so both sides meet. Undefined for anything that
 * isn't an http(s) or file address. Pure.
 */
export function documentKey(href: string): string | undefined {
  let u: URL;
  try {
    u = new URL(href.trim());
  } catch {
    return undefined;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'file:') return undefined;
  const path = trimTrailingSlashes(u.pathname.replace(INDEX_FILE, '/'));
  const params = [...u.searchParams.entries()]
    .filter(([key]) => !TRACKING_PARAM.test(key))
    .sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(params).toString();
  return `${u.protocol}//${u.host.toLowerCase()}${path}${query ? `?${query}` : ''}`;
}

/** True when the address points at a place inside its document (`#hours`). Pure. */
const hasFragment = (href: string): boolean => {
  try {
    return new URL(href).hash.length > 1;
  } catch {
    return false;
  }
};

/** The scanned pages by document, first view of each (scan order, first viewport). Pure. */
export function indexViews(views: readonly PageTitleView[]): Map<string, PageTitleView> {
  const index = new Map<string, PageTitleView>();
  for (const view of views) {
    const key = documentKey(view.url);
    if (key && !index.has(key)) index.set(key, view);
  }
  return index;
}

/** A destination the scan visited, as a finding's evidence lists it. */
export interface DestinationPage {
  /** The destination as the finding names it. */
  url: string;
  title: string;
  heading?: string;
}

const clip = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > TEXT_CHARS ? `${t.slice(0, TEXT_CHARS - 1)}…` : t;
};

/** How the destinations of a same-name group compare. */
export type DestinationVerdict = 'same-page' | 'different-pages' | 'unknown';

/**
 * One page at two addresses: the same non-empty main heading and title, and the same content where
 * both views have a content hash. Pages built from one template with the same heading but other
 * content are not the same page. Pure.
 */
export function isSamePage(a: PageTitleView, b: PageTitleView): boolean {
  const heading = normalizeTitle(a.heading ?? '');
  const title = normalizeTitle(a.title);
  if (!heading || heading !== normalizeTitle(b.heading ?? '')) return false;
  if (!title || title !== normalizeTitle(b.title)) return false;
  return !(a.contentKey && b.contentKey && a.contentKey !== b.contentKey);
}

/** Two pages that each have a main heading, and different ones. Pure. */
export function haveDifferentHeadings(a: PageTitleView, b: PageTitleView): boolean {
  const ha = normalizeTitle(a.heading ?? '');
  const hb = normalizeTitle(b.heading ?? '');
  return Boolean(ha && hb && ha !== hb);
}

const pairs = <T>(items: readonly T[]): [T, T][] =>
  items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

/** What the scan knows about a list of destinations. */
export interface DestinationComparison {
  /** The destinations the scan visited, in the order given. */
  pages: DestinationPage[];
  verdict: DestinationVerdict;
}

/**
 * Looks each destination up among the scanned pages and compares them (`hrefs` as a same-name
 * group lists them, at least two). `same-page` needs every destination visited, as different
 * documents, with no fragment (a fragment opens one part of a page, and two parts can differ), and
 * every pair `isSamePage`. `different-pages` needs every destination visited, as different
 * documents, and every pair `haveDifferentHeadings`. Anything else is `unknown`. Pure.
 */
export function compareDestinations(
  hrefs: readonly string[],
  index: ReadonlyMap<string, PageTitleView>,
): DestinationComparison {
  const looked = hrefs.map((url) => {
    const key = documentKey(url);
    return { url, key, view: key ? index.get(key) : undefined };
  });
  const pages = looked.flatMap(({ url, view }) =>
    view
      ? [{ url, title: clip(view.title), ...(view.heading ? { heading: clip(view.heading) } : {}) }]
      : [],
  );
  const views = looked.map((l) => l.view).filter((v): v is PageTitleView => v !== undefined);
  const documents = new Set(looked.map((l) => l.key));
  const comparable =
    hrefs.length >= 2 && views.length === hrefs.length && documents.size === hrefs.length;
  if (!comparable) return { pages, verdict: 'unknown' };
  if (!hrefs.some(hasFragment) && pairs(views).every(([a, b]) => isSamePage(a, b)))
    return { pages, verdict: 'same-page' };
  if (pairs(views).every(([a, b]) => haveDifferentHeadings(a, b)))
    return { pages, verdict: 'different-pages' };
  return { pages, verdict: 'unknown' };
}

/**
 * Link texts suggested by the pages links open: each page's main heading, else its title, without
 * repeats and without the name the link already has (suggesting "Contact us" for "Contact us"
 * helps no one). Pure.
 */
export function suggestedLinkTexts(pages: readonly DestinationPage[], linkText = ''): string[] {
  const own = normalizeTitle(linkText);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const page of pages) {
    const text = (page.heading || page.title).trim();
    const key = normalizeTitle(text);
    if (!key || key === own || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

const listQuoted = (texts: readonly string[]): string => {
  const shown = texts.slice(0, LISTED).map((t) => quote(t, 60));
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
};

const describePages = (pages: readonly DestinationPage[]): string =>
  pages
    .slice(0, LISTED)
    .map((p) => `${shortPath(p.url)} (${p.heading ? quote(p.heading, 60) : quote(p.title, 60)})`)
    .join(', ');

const linkTextOf = (f: Finding): string => {
  const text = f.evidence.data?.['linkText'];
  return typeof text === 'string' ? text : (f.target.name ?? '');
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** The fix with a link text suggested from the destinations, when there is one. Pure. */
function withSuggestion(
  f: Finding,
  pages: readonly DestinationPage[],
  several: boolean,
): string | undefined {
  const texts = suggestedLinkTexts(pages, linkTextOf(f));
  if (!texts.length) return f.fix;
  const suggestion = several
    ? texts.length > 1
      ? `The pages these links open are headed ${listQuoted(texts)}: link names built from those, one per link, would say where each goes.`
      : `A page these links open is headed ${listQuoted(texts)}: a link name built from it would say where that link goes.`
    : `The page this link opens is headed ${listQuoted(texts)}: link text built from that would say where it goes.`;
  return f.fix ? `${f.fix} ${suggestion}` : suggestion;
}

/** The finding with the destinations it opens in its evidence and a suggested link text. Pure. */
export function withDestinationPages(
  f: Finding,
  pages: readonly DestinationPage[],
  several: boolean,
): Finding {
  if (!pages.length) return f;
  const fix = withSuggestion(f, pages, several);
  return {
    ...f,
    ...(fix ? { fix } : {}),
    evidence: {
      ...f.evidence,
      data: { ...f.evidence.data, destinationPages: pages.map((p) => ({ ...p })) },
    },
  };
}

/** A same-name question whose destinations each have their own main heading. Pure. */
export function withDifferentPages(f: Finding, pages: readonly DestinationPage[]): Finding {
  const enriched = withDestinationPages(f, pages, true);
  const links = stringList(f.evidence.data?.['links']).length || pages.length;
  const headings = listQuoted(pages.map((p) => p.heading ?? ''));
  return {
    ...enriched,
    confidence: Math.max(f.confidence, DIFFERENT_PAGES_CONFIDENCE),
    message: `${f.message} The scan visited every destination, and each has its own main heading (${describePages(pages)}).`,
    ...(f.question
      ? {
          question: `The ${links} links named ${quote(linkTextOf(f), 60)} have the same context and open pages headed ${headings}. Do those pages serve the same purpose?`,
        }
      : {}),
  };
}

/** The record that settles a same-name question whose destinations are one page. Pure. */
export function samePageRecord(f: Finding, pages: readonly DestinationPage[]): PassRecord {
  return {
    ruleId: LINK_SAME_NAME,
    wcag: ['2.4.4'],
    engine: RUNNER_ENGINE,
    page: f.page,
    selector: f.target.selector,
    evidence: {
      data: {
        mechanism: 'same-destination-page',
        destinationPages: pages.map((p) => ({ ...p })),
      },
    },
  };
}

/**
 * The link-destination pass after every page of a scan (see the module comment). `views` are the
 * scan's title views (`PageScanResult.titleViews`). Findings the pass doesn't touch pass through
 * unchanged, in order. Pure.
 */
export function linkDestinationPass(
  findings: readonly Finding[],
  views: readonly PageTitleView[],
): { findings: Finding[]; resolved: ResolvedFinding[] } {
  if (!views.length) return { findings: [...findings], resolved: [] };
  const index = indexViews(views);
  const kept: Finding[] = [];
  const resolved: ResolvedFinding[] = [];
  for (const f of findings) {
    if (GROUP_RULES.has(f.ruleId)) {
      const hrefs = stringList(f.evidence.data?.['destinations']);
      const { pages, verdict } = compareDestinations(hrefs, index);
      if (f.ruleId === LINK_SAME_NAME && f.tier === 'needs-review' && verdict === 'same-page')
        resolved.push({ finding: f, resolvedBy: samePageRecord(f, pages) });
      else if (f.ruleId === LINK_SAME_NAME && verdict === 'different-pages')
        kept.push(withDifferentPages(f, pages));
      else kept.push(withDestinationPages(f, pages, true));
    } else if (f.ruleId === LINK_PURPOSE_UNCLEAR) {
      const href = f.evidence.data?.['destination'];
      const { pages } = compareDestinations(typeof href === 'string' ? [href] : [], index);
      kept.push(withDestinationPages(f, pages, false));
    } else kept.push(f);
  }
  return { findings: kept, resolved };
}
