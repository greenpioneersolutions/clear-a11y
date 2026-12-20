import type { RuleMeta } from '@clear-a11y/core';
import { contentWords } from '../lib/title-words.js';

export const pageTitleSiteNameOnlyRule: RuleMeta = {
  id: 'at/page-title-site-name-only',
  engine: 'engine-at',
  wcag: ['2.4.2'],
  tier: 'needs-review',
  title: 'Page title names only the site, not the page',
  description:
    'On a page that isn\'t the home page, the title is only the site name (the name of the logo or home link), or only the site part of the main heading ("University of Arkham" on a page headed "Search results for "accessibility" at the University of Arkham"). Every such page sounds the same when a screen reader announces its title, and looks the same in browser tabs, history and bookmarks, so people can\'t tell where they are or find the page again.',
  fix: 'Start the title with what this page is, then the site name: if the main heading is "Search results for \\"ferns\\"", use `<title>Search results for "ferns" – Northwind Gardens</title>`. The home page may be titled with the site name alone.',
};

/** A link to the site's home page: a logo link, a link to `/`, or `rel="home"`. */
export interface HomeLink {
  /** The link's text, or its image's alt text. */
  name: string;
  /** The link's address, resolved. */
  href: string;
}

export interface PageTitleSiteNameOnlyInput {
  /** The title browsers use (`document.title`). */
  title: string;
  url: string;
  /** The first visible level-1 heading that isn't only a logo link. */
  h1?: string;
  /** The first visible heading inside `<main>`, of any level. */
  mainHeading?: string;
  homeLinks: HomeLink[];
}

export type PageTitleSiteNameOnlyBasis =
  /** The title is a home link's name. */
  | 'site-name'
  /** The title is the part of the heading after "at", "from" or a separator (ACT `c4a8a4` failed example 3). */
  | 'heading-site-part';

export interface PageTitleSiteNameOnlyResult {
  basis: PageTitleSiteNameOnlyBasis;
  /** The heading that says what the page is. */
  heading: string;
  /** For `site-name`: the home link name the title matches. */
  siteName?: string;
}

/** Scripts written without spaces between words: word comparison says nothing there. */
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;

/**
 * Where a heading names the site after the page: "Search results for "x" at the University of
 * Arkham", "Fern care – Northwind Gardens". The parts after one of these can be the site part.
 */
const HEADING_SPLIT = /\s+(?:at|from)\s+(?:the\s+)?|\s+[|\-–—·•]\s+|\s*[|·•]\s*|:\s+/i;

/** The heading has at least this many words the title leaves out. */
const MIN_DROPPED_WORDS = 2;

const sameWords = (a: string[], b: string[]) =>
  a.length === b.length && a.every((w) => b.includes(w));

/** True for an address that is a site's home: `/`, `/index.html`, `/en/`, `/home`. */
export function isHomePath(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  return /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/?)?(?:(?:index|default|home)(?:\.\w+)?\/?)?$/i.test(
    path,
  );
}

const withoutHash = (href: string) => {
  try {
    const u = new URL(href);
    u.hash = '';
    return u.href;
  } catch {
    return href;
  }
};

/** The page is the site's home page: a home address, or a home link points at this page. */
export function isHomePage(url: string, homeLinks: HomeLink[]): boolean {
  if (isHomePath(url)) return true;
  const here = withoutHash(url);
  return homeLinks.some((l) => withoutHash(l.href) === here);
}

/**
 * Pure analysis for at/page-title-site-name-only (2.4.2, ACT `c4a8a4`). On a page that isn't the
 * home page and has a main heading (the first `<h1>` that isn't only a logo link, or the first
 * heading in `<main>`), reports a title that is:
 * - only the site name: its content words are exactly a home link's ("Northwind Gardens"), and
 *   the heading says something else;
 * - only the site part of the heading: the part after "at", "from" or a separator, leaving out
 *   two or more of the heading's words ("University of Arkham" over "Search results for
 *   "accessibility" at the University of Arkham").
 * Skips pages with no heading, the home page, and titles or headings in scripts written without
 * spaces (Chinese, Japanese, Thai), where comparing words says nothing.
 *
 * A title that shares no word with the heading is left to the AI judge (#166): titles that
 * describe the page in other words are common, and code can't tell them from wrong titles.
 */
export function detectSiteNameOnlyTitle(
  input: PageTitleSiteNameOnlyInput,
): PageTitleSiteNameOnlyResult | undefined {
  const title = input.title.replace(/\s+/g, ' ').trim();
  const titleWords = contentWords(title);
  if (!titleWords.length) return undefined;
  const headings = [input.h1, input.mainHeading]
    .map((h) => h?.replace(/\s+/g, ' ').trim() ?? '')
    .filter((h, i, all) => contentWords(h).length > 0 && all.indexOf(h) === i);
  if (!headings.length) return undefined;
  if (UNSPACED_SCRIPT.test(title) || headings.some((h) => UNSPACED_SCRIPT.test(h)))
    return undefined;
  if (isHomePage(input.url, input.homeLinks)) return undefined;

  const site = input.homeLinks.find((l) => {
    const words = contentWords(l.name);
    return words.length > 0 && sameWords(words, titleWords);
  });
  if (site) {
    // A heading that is itself just the site name says no more than the title does.
    const specific = headings.find((h) => !sameWords(contentWords(h), titleWords));
    return specific ? { basis: 'site-name', heading: specific, siteName: site.name } : undefined;
  }

  for (const h of headings) {
    const dropped = contentWords(h).filter((w) => !titleWords.includes(w));
    if (dropped.length < MIN_DROPPED_WORDS) continue;
    const parts = h.split(HEADING_SPLIT).slice(1);
    if (parts.some((p) => sameWords(contentWords(p), titleWords)))
      return { basis: 'heading-site-part', heading: h };
  }
  return undefined;
}
