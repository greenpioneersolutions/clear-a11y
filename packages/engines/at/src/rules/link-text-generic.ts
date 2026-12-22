import {
  GENERIC_LINK_PHRASES,
  isGenericLinkText,
  normalizeLinkText,
  type RuleMeta,
} from '@clear-a11y/core';
import { headerTextFor, type GridCell } from '../lib/table-grid.js';

export const linkTextGenericRule: RuleMeta = {
  id: 'at/link-text-generic',
  engine: 'engine-at',
  wcag: ['2.4.4'],
  tier: 'likely',
  title: 'Same generic link text for different destinations',
  description:
    'Several links have the same generic text ("Click here", "Read more", "More") but go to different places, and nothing in their sentence, list item, table headers, heading or description tells them apart. Screen reader users who list or tab through links hear the same words several times and cannot tell where each one goes.',
  fix: 'Make each link text say where it goes ("Accessibility testing guide"), or give each link distinguishing context in the same sentence, list item or table cell, or an aria-describedby description.',
};

/**
 * The English generic link phrases, normalized (see `normalizeLinkText`). The lists for every
 * language live in `@clear-a11y/core` (`GENERIC_LINK_PHRASES`); the rules pick one by the link's
 * `lang` with `isGenericLinkText`. Kept for the `@clear-a11y/engine-at/link-text` export.
 */
export const GENERIC_LINK_TEXT: ReadonlySet<string> = new Set(
  (GENERIC_LINK_PHRASES['en'] ?? []).map(normalizeLinkText),
);

export { isGenericLinkText, normalizeLinkText };

export interface LinkInfo {
  selector: string;
  /** Accessible name (aria-labelledby, aria-label, text, img alt, title). */
  name: string;
  /**
   * The link's language: the `lang` of the nearest element that has one (the page's `<html
   * lang>` when nothing closer sets it). Picks the generic phrase list; empty means English only.
   */
  lang?: string;
  /** Where the name came from: `attribute` for aria-labelledby or aria-label, else `contents`. */
  nameFrom?: 'contents' | 'attribute';
  /** Resolved destination, or "" when the link has no href (a scripted `role="link"`). */
  href: string;
  /**
   * Text of the enclosing sentence container (p, li, td...) other than the link itself, plus the
   * rest of the list item that container sits in (a search result's title for its section links).
   */
  blockText: string;
  /** Own text of the list items the link's list item is nested in ("Ulysses" above "EPUB"). */
  parentItems?: string;
  /** Text of the table header cells associated with the link's cell (`headers`, `th`, `scope`). */
  tableHeaders?: string;
  /** Nearest heading before the link (real headings only: text styled as one is no context). */
  heading: string;
  /** Accessible description: aria-describedby, aria-description, or a title that isn't the name. */
  description: string;
  /** Text inside the link hidden from everyone (display:none, visibility:hidden, hidden). */
  hiddenText?: string;
  /**
   * The paragraph the link sits in: its sentence container, or else the element around it that
   * holds text of its own (a `<div>` written as a paragraph). Undefined when there is none.
   */
  paragraph?: LinkParagraph;
}

export interface LinkParagraph {
  /** Which paragraph on the page: links with the same id share one. */
  id: number;
  /** The link's place among the paragraph's links (0 for the first). */
  index: number;
  /** The paragraph's text other than the link's own. */
  text: string;
  /**
   * Text between the paragraph's previous link (or its start) and this link, image alt text
   * included. Undefined when it couldn't be read.
   */
  before?: string;
}

export interface LinkGroup {
  name: string;
  /** True when the shared name is on the generic list for the first link's language ("Read more"). */
  generic: boolean;
  links: LinkInfo[];
  /** The different destinations, normalized. */
  hrefs: string[];
}

/** Query parameters that track a click and don't change the page a link opens. */
const TRACKING_PARAM = /^(utm_[a-z]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl|yclid)$/i;

/**
 * A destination two links can be compared by: lower-case host, no trailing slash or index page,
 * no tracking parameters, other parameters sorted. The fragment is kept, because "#award" and
 * "#hiring" open different parts of a page. Returns null when there is no destination to compare
 * (no href, or a `javascript:` URL).
 */
export function normalizeDestination(href: string): string | null {
  const raw = href.trim();
  if (!raw || /^javascript:/i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  url.hostname = url.hostname.toLowerCase();
  url.pathname = url.pathname.replace(/\/(index|default)\.(html?|php|aspx?)$/i, '/');
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !TRACKING_PARAM.test(key))
    .sort(([a], [b]) => a.localeCompare(b));
  url.search = new URLSearchParams(params).toString();
  return url.href;
}

/** The context sources Understanding 2.4.4 accepts, other than the heading before the link. */
export function closeContext(link: LinkInfo): string {
  return [link.blockText, link.parentItems, link.tableHeaders, link.description]
    .map((t) => normalizeLinkText(t ?? ''))
    .filter(Boolean)
    .join(' | ');
}

/**
 * Groups links by accessible name plus their programmatically determined context: the rest of
 * their sentence container, the list items above it, associated table headers, their description
 * and the heading before them. A group whose links go to two or more destinations can't be told
 * apart. Links with no letters or digits in their name, and links with no comparable destination,
 * are left out.
 */
export function findSameNameLinkGroups(links: readonly LinkInfo[]): LinkGroup[] {
  const groups = new Map<string, LinkGroup>();
  for (const link of links) {
    const name = normalizeLinkText(link.name);
    const href = normalizeDestination(link.href);
    if (!name || href === null) continue;
    const key = `${name}|${closeContext(link)}|${normalizeLinkText(link.heading)}`;
    const group = groups.get(key) ?? {
      name,
      generic: isGenericLinkText(name, link.lang),
      links: [],
      hrefs: [],
    };
    group.links.push(link);
    if (!group.hrefs.includes(href)) group.hrefs.push(href);
    groups.set(key, group);
  }
  return [...groups.values()].filter((g) => g.hrefs.length >= 2);
}

/** Pure analysis for at/link-text-generic: the same-name groups whose name is generic. */
export function findGenericLinkGroups(links: readonly LinkInfo[]): LinkGroup[] {
  return findSameNameLinkGroups(links).filter((g) => g.generic);
}

/** True when the link is part of an ambiguous generic-text group. */
export function detectLinkTextGeneric(link: LinkInfo, all: readonly LinkInfo[]): boolean {
  return findGenericLinkGroups(all).some((g) => g.links.includes(link));
}

export interface RawLink extends LinkInfo {
  /** The table cell the link is in: which table, row and cell, and its `headers` text. */
  cell?: { table: number; row: number; index: number; headers: string };
}

export interface RawLinks {
  links: RawLink[];
  /** The tables links sit in, as rows of cells (see table-grid.ts). */
  tables: GridCell[][][];
}

/**
 * Fills in each link's associated table header text: the cells its `headers` attribute names, or
 * else the header cells the table model assigns to its cell.
 */
export function withTableHeaders({ links, tables }: RawLinks): LinkInfo[] {
  return links.map(({ cell, ...link }) => {
    if (!cell) return link;
    const rows = tables[cell.table];
    const tableHeaders = cell.headers || (rows ? headerTextFor(rows, cell.row, cell.index) : '');
    return tableHeaders ? { ...link, tableHeaders } : link;
  });
}
