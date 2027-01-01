import { ensureHelpers, type Page } from '@clear-a11y/browser';
import {
  toConsistencyView,
  type PageConsistencyView,
  type RawConsistencyView,
  type RawControl,
  type RawLink,
  type RawNav,
  type RawText,
  type Slot,
} from './consistency.js';
import { readWayMarkers } from './multiple-ways-page.js';

/** Limits of one page read. */
export interface ConsistencyReadLimits {
  /** Links and buttons read. */
  maxControls: number;
  /** Navigation landmarks read. */
  maxNavs: number;
  /** Links read per navigation landmark. */
  maxNavLinks: number;
  /** Texts that may hold a phone number read (3.2.6). */
  maxTexts: number;
  /** Text nodes looked at for phone numbers. */
  maxTextNodes: number;
}

export const CONSISTENCY_READ_LIMITS: ConsistencyReadLimits = {
  maxControls: 600,
  maxNavs: 10,
  maxNavLinks: 200,
  maxTexts: 50,
  maxTextNodes: 20000,
};

/**
 * Runs in the page (self-contained; needs `ensureHelpers` for selectors). Reads what the
 * consistency pass compares across pages: every link and button (destination, the image it shows
 * when it shows no text, accessible name, and whether it is in the page's repeated parts), and
 * every navigation landmark's links in order. Hidden menus count: a menu that is collapsed on this
 * page is still the same navigation. For 3.2.6 it also reads the page's language and the shown
 * text in the repeated parts, outside links and buttons, that has seven or more digits (a phone
 * number, which `phoneNumbersIn` finds on the Node side). Only reads.
 */
export function readConsistency(limits: ConsistencyReadLimits): RawConsistencyView {
  const helpers = window.__clearA11y;
  const selectorOf = (el: Element): string => helpers?.selector(el) ?? el.localName;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const main = document.querySelector('main, [role="main"]');
  const REPEATED =
    'header, nav, footer, aside, [role="banner"], [role="navigation"], [role="contentinfo"], [role="complementary"], [role="search"]';
  const here = location.href.split('#')[0];

  const slotOf = (el: Element): Slot => {
    if (!main) return 'page';
    if (main.contains(el)) return 'main';
    return main.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING
      ? 'before-main'
      : 'after-main';
  };
  const repeatedPart = (el: Element): boolean =>
    main ? !main.contains(el) : el.closest(REPEATED) !== null;

  // Text of a subtree as an accessible name: text, image alt and svg titles; skips hidden parts.
  const textOf = (node: Node, depth: number): string => {
    if (depth > 40) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (!(node instanceof Element)) return '';
    if (node.getAttribute('aria-hidden') === 'true') return '';
    const tag = node.localName;
    if (tag === 'script' || tag === 'style' || tag === 'template') return '';
    if (tag === 'img' || tag === 'area') return ` ${node.getAttribute('alt') ?? ''} `;
    if (tag === 'input') {
      const input = node as HTMLInputElement;
      return ` ${input.type === 'image' ? (input.alt ?? '') : input.value} `;
    }
    if (tag === 'svg')
      return ` ${node.getAttribute('aria-label') ?? node.querySelector('title')?.textContent ?? ''} `;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return '';
    let text = '';
    for (const child of Array.from(node.childNodes)) text += textOf(child, depth + 1);
    return style.display.startsWith('inline') ? text : ` ${text} `;
  };
  const byIds = (ids: string) =>
    clean(
      ids
        .split(/\s+/)
        .slice(0, 10)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  const nameOf = (el: Element): string => {
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = byIds(by);
      if (t) return t;
    }
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    if (el instanceof HTMLInputElement) {
      if (el.type === 'image') return clean(el.alt || el.value);
      return (
        clean(el.value) || (el.type === 'submit' ? 'Submit' : el.type === 'reset' ? 'Reset' : '')
      );
    }
    const text = clean(textOf(el, 0));
    if (text) return text;
    return clean(el.getAttribute('title'));
  };
  // Text the control shows itself (not alt text): a control without any shows only an icon.
  const ownText = (el: Element): string => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let n = walker.nextNode(); n && text.length < 200; n = walker.nextNode())
      if (!n.parentElement?.closest('svg')) text += n.textContent ?? '';
    return clean(text);
  };
  const resolve = (url: string | null | undefined): string | undefined => {
    if (!url) return undefined;
    try {
      return new URL(url, document.baseURI).href;
    } catch {
      return undefined;
    }
  };
  const iconOf = (el: Element): string | undefined => {
    if (el instanceof HTMLInputElement) return el.type === 'image' ? resolve(el.src) : undefined;
    if (ownText(el)) return undefined;
    const img = el.querySelector('img[src]');
    if (img) return resolve(img.getAttribute('src'));
    const use = el.querySelector('svg use');
    return resolve(use?.getAttribute('href') ?? use?.getAttribute('xlink:href'));
  };
  const linkOf = (el: Element): RawLink | undefined => {
    if (!(el instanceof HTMLAnchorElement || el instanceof HTMLAreaElement)) return undefined;
    if (!el.hasAttribute('href')) return undefined;
    const href = el.href;
    const [doc, ...rest] = href.split('#');
    const fragment = rest.join('#');
    const sameDocument = doc === here && fragment.length > 0;
    let localTarget = false;
    if (sameDocument) {
      let id = fragment;
      try {
        id = decodeURIComponent(fragment);
      } catch {
        // keep it as written
      }
      const target = document.getElementById(id) ?? document.getElementsByName(id)[0] ?? null;
      localTarget = target !== null && (main ? main.contains(target) : true);
    }
    return { href, sameDocument, localTarget };
  };
  const rendered = (el: Element) =>
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  const controls: RawControl[] = [];
  const controlEls: Element[] = [];
  const found = document.querySelectorAll(
    'a[href], area[href], button, input[type="image"], input[type="submit"], input[type="button"], [role="link"], [role="button"]',
  );
  for (const el of Array.from(found)) {
    if (controls.length >= limits.maxControls) break;
    if (el.closest('[aria-hidden="true"], template')) continue;
    const link = linkOf(el);
    const icon = iconOf(el);
    controlEls.push(el);
    controls.push({
      ...(link ? { link } : {}),
      ...(icon ? { icon } : {}),
      name: nameOf(el).slice(0, 300),
      selector: selectorOf(el),
      repeatedPart: repeatedPart(el),
      rendered: rendered(el),
      slot: slotOf(el),
    });
  }

  const navs: RawNav[] = [];
  for (const nav of Array.from(document.querySelectorAll('nav, [role="navigation"]'))) {
    if (navs.length >= limits.maxNavs) break;
    const by = nav.getAttribute('aria-labelledby');
    const label = (by ? byIds(by) : '') || clean(nav.getAttribute('aria-label'));
    const links: RawNav['links'] = [];
    for (const a of Array.from(nav.querySelectorAll('a[href]'))) {
      if (links.length >= limits.maxNavLinks) break;
      const link = linkOf(a);
      if (link) links.push({ link, name: nameOf(a).slice(0, 300) });
    }
    navs.push({ selector: selectorOf(nav), label: label.slice(0, 300), links });
  }
  // How many read controls come before a node, by binary search (controls are in page order).
  const controlsBefore = (node: Node): number => {
    let lo = 0;
    let hi = controlEls.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const el = controlEls[mid] as Element;
      if (el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const texts: RawText[] = [];
  const SKIP_TEXT =
    'a[href], area[href], button, [role="link"], [role="button"], [aria-hidden="true"], template, script, style, noscript, select, textarea';
  if (document.body) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (
      let n = walker.nextNode();
      n && texts.length < limits.maxTexts && seen < limits.maxTextNodes;
      n = walker.nextNode()
    ) {
      seen++;
      const value = n.textContent ?? '';
      let digits = 0;
      for (let i = 0; i < value.length && i < 2000 && digits < 7; i++) {
        const code = value.charCodeAt(i);
        if ((code >= 48 && code <= 57) || (code >= 0xff10 && code <= 0xff19)) digits++;
      }
      if (digits < 7) continue;
      const parent = n.parentElement;
      if (!parent || !repeatedPart(parent) || parent.closest(SKIP_TEXT) || !rendered(parent))
        continue;
      texts.push({
        text: clean(value.slice(0, 600)).slice(0, 300),
        selector: selectorOf(parent),
        slot: slotOf(parent),
        before: controlsBefore(n),
      });
    }
  }
  // The page's language: `<html lang>`, or `<body lang>` when `<html>` has none.
  const lang = clean(
    document.documentElement.getAttribute('lang') || document.body?.getAttribute('lang'),
  ).slice(0, 35);
  return { controls, navs, ...(lang ? { lang } : {}), ...(texts.length ? { texts } : {}) };
}

/**
 * Reads a page's links, buttons and navigations for the consistency pass, and its search and
 * process-step markers for the 2.4.5 pass (`multipleWaysPass`).
 */
export async function readConsistencyView(
  page: Page,
  url: string,
  viewport: string,
  limits: ConsistencyReadLimits = CONSISTENCY_READ_LIMITS,
): Promise<PageConsistencyView> {
  await ensureHelpers(page);
  const raw = await page.evaluate(readConsistency, limits);
  // The 2.4.5 markers (search, process step) are read beside the links; a page that fails to give
  // them is judged on its links alone.
  const ways = await page.evaluate(readWayMarkers).catch(() => undefined);
  return toConsistencyView(url, viewport, ways ? { ...raw, ways } : raw);
}
