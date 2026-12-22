import type { Page } from '@clear-a11y/browser';

/**
 * Link text (2.4.2, #203 lead 2): the address and text of each link on a page the scan already
 * loaded. What other pages call a page is evidence for its title: the runner groups these by
 * destination after the scan and compares them with each page's title. Reading only looks at the
 * page; nothing is fetched or clicked.
 */

/** One link on a page: its resolved address and its text. */
export interface PageLink {
  /** The link's absolute address (`a.href`), with any fragment. */
  href: string;
  /** What the link is called: `aria-labelledby`, `aria-label`, its text with image alt text, or `title`. */
  text: string;
}

/** Limits for one read. */
export interface PageLinkLimits {
  /** Links kept per page; later ones are dropped. */
  maxLinks: number;
  /** Characters kept of each link's text. */
  maxChars: number;
}

/** Links kept per page. */
export const MAX_PAGE_LINKS = 500;
/** Characters kept of each link's text. */
export const LINK_TEXT_CHARS = 150;

export const PAGE_LINK_LIMITS: PageLinkLimits = {
  maxLinks: MAX_PAGE_LINKS,
  maxChars: LINK_TEXT_CHARS,
};

/**
 * Runs in the page: every `a[href]` and `area[href]` to an `http:` or `https:` address, with what
 * it is called. The name is a short version of the accessible name: `aria-labelledby`, then
 * `aria-label`, then the link's text (image `alt` and SVG `<title>` included, `aria-hidden`
 * content left out), then `title`. Links without a name are left out; the same address and name
 * twice on one page is kept once.
 */
export function readRawPageLinks(limits: PageLinkLimits): PageLink[] {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const textOf = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    if (el.getAttribute('aria-hidden') === 'true') return '';
    const tag = el.localName;
    if (tag === 'script' || tag === 'style' || tag === 'template') return '';
    if (tag === 'img' || (tag === 'input' && el.getAttribute('type') === 'image'))
      return ` ${el.getAttribute('alt') ?? ''} `;
    if (tag === 'svg') return ` ${el.querySelector('title')?.textContent ?? ''} `;
    let out = '';
    for (const child of el.childNodes) out += textOf(child);
    return out;
  };
  const nameOf = (el: Element): string => {
    const ids = clean(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
    const labelled = clean(ids.map((id) => document.getElementById(id)?.textContent).join(' '));
    if (labelled) return labelled;
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    const text = clean(el.localName === 'area' ? el.getAttribute('alt') : textOf(el));
    return text || clean(el.getAttribute('title'));
  };
  const seen = new Set<string>();
  const out: PageLink[] = [];
  for (const el of document.querySelectorAll('a[href], area[href]')) {
    if (out.length >= limits.maxLinks) break;
    const link = el as HTMLAnchorElement | HTMLAreaElement;
    if (link.protocol !== 'http:' && link.protocol !== 'https:') continue;
    const text = nameOf(el).slice(0, limits.maxChars);
    if (!text) continue;
    const key = `${link.href}\u0000${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ href: link.href, text });
  }
  return out;
}

/** Reads the links of a loaded page with their text. Read-only. */
export async function readPageLinks(
  page: Page,
  limits: PageLinkLimits = PAGE_LINK_LIMITS,
): Promise<PageLink[]> {
  return page.evaluate(readRawPageLinks, limits);
}
