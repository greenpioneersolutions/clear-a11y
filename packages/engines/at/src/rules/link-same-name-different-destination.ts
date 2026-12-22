import type { RuleMeta } from '@clear-a11y/core';
import {
  findSameNameLinkGroups,
  normalizeLinkText,
  type LinkGroup,
  type LinkInfo,
} from './link-text-generic.js';

export const linkSameNameDifferentDestinationRule: RuleMeta = {
  id: 'at/link-same-name-different-destination',
  engine: 'engine-at',
  wcag: ['2.4.4'],
  tier: 'needs-review',
  title: 'Same link name for different destinations',
  description:
    'Two or more links have the same name ("Contact us", "ACT rules") and the same context (list items above them, table headers, description and heading before them), each standing alone in its paragraph, list item or cell, or sharing one paragraph (side by side, or opening one page with different parameters), but go to different URLs. If the pages serve different purposes, screen reader users who list or tab through links cannot tell which is which. Different URLs can still serve one purpose (a redirect, a copy of the page), so this is a question for a person.',
  fix: 'If the links go to different things, name each one for where it goes ("Contact us by chat", "Contact us by phone"), or give each its own context: its own sentence, list item or table cell with words that tell it apart, or an aria-describedby description. If they serve the same purpose, no change is needed.',
};

/** Most groups asked about per page, so a long product list stays readable. */
export const MAX_SAME_NAME_GROUPS = 10;

/** Why a group of links that share one paragraph is asked about (see `sharedParagraphCase`). */
export type SharedParagraphCase = 'same-page' | 'side-by-side';

export interface SameNameGroup extends LinkGroup {
  /** Set when the links share one paragraph with other text: why the group is still asked. */
  sharedParagraph?: SharedParagraphCase;
}

const words = (s: string | undefined) => normalizeLinkText(s ?? '');

/** True when no text shares the link's paragraph, list item or cell. */
const standsAlone = (l: LinkInfo) => !words(l.blockText) && !words(l.paragraph?.text);

const parseUrl = (href: string): URL | null => {
  try {
    return new URL(href);
  } catch {
    return null;
  }
};

/**
 * For same-name links that share one paragraph with other text, which ACT fd3a94 counts as the
 * same context for each of them. ACT passes most such pairs that go to separate pages ("Learn more
 * (About us) and get in touch (About us)": the pages serve the purposes the words give), so a pair
 * is asked about only when:
 *
 * - `same-page`: every link opens one page and only the query parameters differ
 *   (`contact-us?page=1`, `contact-us?page=2`). The name and the address both say "the same page",
 *   and only the page can show whether the parameter changes its purpose (fd3a94 Failed 1);
 * - `side-by-side`: the links follow each other with no words between them, on one site. Nothing
 *   in the sentence is closer to one link than to the other (fd3a94 Failed 7 and 8). Same-name
 *   links side by side to different sites are a set of equivalent places more often than not
 *   ("We are on social media: ACT rules ACT rules", fd3a94 Passed 9), so those are left out.
 *
 * Returns undefined for any other group, and for links in different paragraphs.
 */
export function sharedParagraphCase(group: LinkGroup): SharedParagraphCase | undefined {
  const paragraphs = group.links.map((l) => l.paragraph);
  const first = paragraphs[0];
  if (!first || paragraphs.some((p) => !p || p.id !== first.id)) return undefined;
  const urls = group.hrefs.map(parseUrl);
  if (urls.some((u) => !u)) return undefined;
  const parsed = urls as URL[];
  const pages = new Set(parsed.map((u) => `${u.origin}${u.pathname}`));
  const queries = new Set(parsed.map((u) => u.search));
  if (pages.size === 1 && queries.size > 1) return 'same-page';
  const origins = new Set(parsed.map((u) => u.origin));
  const adjacent = paragraphs.every((p, i) => {
    if (i === 0) return true;
    const prev = paragraphs[i - 1]!;
    return p!.index === prev.index + 1 && p!.before !== undefined && !words(p!.before);
  });
  return origins.size === 1 && adjacent ? 'side-by-side' : undefined;
}

/**
 * Pure analysis for at/link-same-name-different-destination: same-name groups whose name is not
 * on the generic list (those are at/link-text-generic's, at `likely`). Only the destination can
 * show whether two URLs serve the same purpose (ACT rule fd3a94 passes some that do), so each
 * group becomes one question.
 *
 * A group is asked about when its links stand alone in their paragraph, list item or cell, or sit
 * in no sentence at all. Links that share one paragraph with other text have the same context in
 * ACT's terms, but most such pairs in fd3a94 pass, so they are asked about only in the cases
 * `sharedParagraphCase` names. Links in different blocks that each hold other text are left out:
 * that text is context this check can't compare.
 */
export function findSameNameDifferentDestinationGroups(
  links: readonly LinkInfo[],
): SameNameGroup[] {
  const out: SameNameGroup[] = [];
  for (const group of findSameNameLinkGroups(links)) {
    if (group.generic) continue;
    if (group.links.every(standsAlone)) {
      out.push(group);
      continue;
    }
    const sharedParagraph = sharedParagraphCase(group);
    if (sharedParagraph) out.push({ ...group, sharedParagraph });
  }
  return out.slice(0, MAX_SAME_NAME_GROUPS);
}

/** Longest inline script read for a destination; longer handlers are cut, never scanned whole. */
export const MAX_SCRIPT_LENGTH = 2000;

const isIdentChar = (c: string | undefined) =>
  c !== undefined &&
  ((c >= 'a' && c <= 'z') ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9') ||
    c === '_' ||
    c === '$');

/** Objects whose `location` is the page's: `window.location`, `document.location` and so on. */
const LOCATION_OWNERS = new Set(['window', 'document', 'self', 'top', 'globalThis']);

const skipSpaces = (s: string, i: number) => {
  let j = i;
  while (j < s.length && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
  return j;
};

/** True when `location` at `i` is the page's location, not part of a longer name or `a.location`. */
function isPageLocation(s: string, i: number): boolean {
  const before = s[i - 1];
  if (before === undefined) return true;
  if (isIdentChar(before)) return false;
  if (before !== '.') return true;
  let k = i - 2;
  const end = i - 1;
  while (k >= 0 && end - k <= 12 && isIdentChar(s[k])) k--;
  return LOCATION_OWNERS.has(s.slice(k + 1, end)) && s[k] !== '.' && !isIdentChar(s[k]);
}

/**
 * The string literal starting at `i` (quoted with ', " or `), or null when there is none, it never
 * ends, it holds a `${…}` part, or something other than the end of the statement follows it
 * (`'/a?id=' + id` is built at run time).
 */
function readLiteral(s: string, i: number): string | null {
  const quote = s[i];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  let out = '';
  let k = i + 1;
  while (k < s.length) {
    const c = s[k]!;
    if (c === quote) {
      const next = s[skipSpaces(s, k + 1)];
      return next === undefined || next === ';' || next === '}' ? out : null;
    }
    if (c === '\\') {
      const escaped = s[k + 1];
      if (escaped === undefined) return null;
      out += escaped;
      k += 2;
      continue;
    }
    if (quote === '`' && c === '$' && s[k + 1] === '{') return null;
    if (quote !== '`' && (c === '\n' || c === '\r')) return null;
    out += c;
    k++;
  }
  return null;
}

/**
 * The address a scripted link opens, read from an inline handler that assigns a literal to the
 * page's location: `location = '/a'`, `location.href = "/a"`, `window.location = '/a'`. Anything
 * built at run time is not read. A hand-written scanner, not a regular expression, so a long
 * hostile handler costs one pass over its first `MAX_SCRIPT_LENGTH` characters.
 */
export function locationAssignment(script: string): string | null {
  const s = script.slice(0, MAX_SCRIPT_LENGTH);
  let from = 0;
  for (;;) {
    const i = s.indexOf('location', from);
    if (i < 0) return null;
    from = i + 8;
    if (!isPageLocation(s, i)) continue;
    let j = from;
    if (s.startsWith('.href', j)) j += 5;
    if (isIdentChar(s[j])) continue;
    j = skipSpaces(s, j);
    if (s[j] !== '=' || s[j + 1] === '=') continue;
    return readLiteral(s, skipSpaces(s, j + 1));
  }
}

/**
 * A `role="link"` element's destination from its inline handler, resolved against the page's
 * address. Only http and https addresses count: `javascript:`, `data:`, `vbscript:` and other
 * schemes are no page to compare.
 */
export function scriptedDestination(onclick: string, baseUrl: string): string | null {
  const literal = locationAssignment(onclick)?.trim();
  if (!literal) return null;
  let url: URL;
  try {
    url = new URL(literal, baseUrl);
  } catch {
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
}

/**
 * Links with the destination their inline handler gives, for scripted links with no `href`.
 * The `onclick` text is dropped from every link.
 */
export function withScriptedDestinations<T extends LinkInfo>(
  links: readonly (T & { onclick?: string })[],
  baseUrl: string,
): T[] {
  return links.map(({ onclick, ...rest }) => {
    const link = rest as unknown as T;
    if (link.href || !onclick) return link;
    const href = scriptedDestination(onclick, baseUrl);
    return href ? { ...link, href } : link;
  });
}
