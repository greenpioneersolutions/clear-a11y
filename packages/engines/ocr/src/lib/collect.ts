import type { OcrImageContext } from './exclusions.js';

/** One image read in the page, with where it is drawn (document coordinates, CSS pixels). */
export interface OcrCandidate extends OcrImageContext {
  /** Built with `window.__clearA11y.selector`, like every other engine's selectors. */
  selector: string;
  /** Short HTML snippet of the element. */
  html: string;
  x: number;
  y: number;
}

export interface OcrCandidates {
  images: OcrCandidate[];
  /** The site's name, from `og:site_name`, `application-name` and the parts of the page title. */
  siteNames: string[];
}

/**
 * Runs in the page (pass it to `page.evaluate` after `ensureHelpers`). Reads, in page order, every
 * visible `<img>`, `<input type="image">`, inline `<svg>` drawn as a picture, `<canvas>` and
 * textless element with a CSS background image, at most `max`, with what tells whether it is a
 * logo or decoration. The pixels are captured afterwards, from the browser.
 */
export function readOcrCandidates(max: number): OcrCandidates {
  const h = window.__clearA11y!;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const textOf = (el: Element | null | undefined) =>
    !el ? '' : clean(el instanceof HTMLElement ? el.innerText : el.textContent);
  const byIds = (ids: string | null) =>
    clean(
      (ids ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  const nameOf = (el: Element) =>
    byIds(el.getAttribute('aria-labelledby')) || clean(el.getAttribute('aria-label'));
  const decorativeOf = (el: Element) => {
    const role = (el.getAttribute('role') ?? '').trim().toLowerCase();
    return role === 'presentation' || role === 'none' || !!el.closest('[aria-hidden="true" i]');
  };
  const fileOf = (url: string) => {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) return '';
    const last = (url.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? '';
    try {
      return decodeURIComponent(last).slice(0, 200);
    } catch {
      return last.slice(0, 200);
    }
  };
  const isHome = (link: Element | null) => {
    if (!(link instanceof HTMLAnchorElement)) return false;
    try {
      const u = new URL(link.href, location.href);
      if (!/^https?:$/.test(u.protocol) || u.origin !== location.origin) return false;
      const last = u.pathname.split('/').pop() ?? '';
      return /^(|index\.html?|home|home\.html?|default\.html?)$/i.test(last) && !u.hash;
    } catch {
      return false;
    }
  };
  const headerImages = new Set<Element>();
  for (const header of Array.from(document.querySelectorAll('header, [role=banner]'))) {
    if (header.closest('article, section, aside, nav') && header.localName === 'header') continue;
    const first = header.querySelector('img, svg, object, input[type=image], canvas');
    if (first) headerImages.add(first);
  }
  const hintsOf = (el: Element) => {
    const control = el.closest('a, button');
    return clean(
      [el, control]
        .filter((e): e is Element => !!e)
        .map((e) => `${e.id} ${e.getAttribute('class') ?? ''}`)
        .join(' '),
    ).slice(0, 200);
  };
  const captionOf = (el: Element): string | null => {
    const figure = el.closest('figure');
    if (!figure) return null;
    const caption = Array.from(figure.children).find((c) => c.localName === 'figcaption');
    return textOf(caption).slice(0, 2000);
  };
  const shown = (el: Element) => {
    if (el.closest('[inert]') || !h.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 && r.height > 0 && r.right + window.scrollX > 0 && r.bottom + window.scrollY > 0
    );
  };

  const images: OcrCandidate[] = [];
  const seen = new Set<Element>();
  const add = (
    el: Element,
    element: OcrImageContext['element'],
    alt: string | null,
    decorative: boolean,
    url: string,
  ) => {
    if (images.length >= max || seen.has(el)) return;
    seen.add(el);
    const r = el.getBoundingClientRect();
    images.push({
      selector: h.selector(el),
      html: h.snippet(el),
      element,
      alt,
      decorative,
      title: clean(el.getAttribute('title')).slice(0, 500),
      fileName: fileOf(url),
      hints: hintsOf(el),
      linkedHome: isHome(el.closest('a[href]')),
      firstInHeader: headerImages.has(el),
      figcaption: captionOf(el),
      width: Math.round(r.width),
      height: Math.round(r.height),
      x: r.left + window.scrollX,
      y: r.top + window.scrollY,
    });
  };

  // <img>, <input type="image">, <canvas> and outermost inline <svg>, in page order.
  const media = document.querySelectorAll('img, input[type=image], canvas, svg');
  for (const el of Array.from(media)) {
    if (images.length >= max) break;
    if (!shown(el)) continue;
    if (el.localName === 'svg') {
      if (el.parentElement?.closest('svg')) continue;
      // Icons inside controls are named by the control; only SVG pictures are read.
      const title = Array.from(el.children).find((c) => c.localName === 'title');
      const alt = nameOf(el) || clean(title?.textContent) || null;
      const role = (el.getAttribute('role') ?? '').trim().toLowerCase();
      if (role !== 'img' && alt === null) continue;
      add(el, 'svg', decorativeOf(el) ? '' : alt, decorativeOf(el), '');
      continue;
    }
    if (el.localName === 'canvas') {
      const alt = nameOf(el) || null;
      add(el, 'canvas', decorativeOf(el) ? '' : alt, decorativeOf(el), '');
      continue;
    }
    const img = el as HTMLImageElement | HTMLInputElement;
    const url = (img instanceof HTMLImageElement && img.currentSrc) || img.src || '';
    if (!url) continue;
    const altAttr = el.hasAttribute('alt') ? clean(el.getAttribute('alt')) : null;
    const decorative = decorativeOf(el) || (altAttr === '' && !nameOf(el));
    const alt = decorative ? '' : nameOf(el) || altAttr;
    add(el, el.localName === 'input' ? 'input-image' : 'img', alt, decorative, url);
  }

  // Elements whose only content is a CSS background image (text in them is read as text).
  let visited = 0;
  let backgrounds = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      const el = n as Element;
      if (el.matches('[inert], script, style, template, noscript, svg, head, select, textarea')) {
        return NodeFilter.FILTER_REJECT;
      }
      return getComputedStyle(el).display === 'none'
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n && visited < 3000; n = walker.nextNode(), visited++) {
    if (images.length >= max || backgrounds >= 20) break;
    const el = n as Element;
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg.includes('url(')) continue;
    if (textOf(el) || el.querySelector('img, object, canvas, video, iframe, embed, svg, input')) {
      continue;
    }
    if (!shown(el)) continue;
    const open = bg.indexOf('url(');
    const close = bg.indexOf(')', open);
    const url = bg
      .slice(open + 4, close < 0 ? undefined : close)
      .trim()
      .replace(/^["']|["']$/g, '');
    if (!url) continue;
    backgrounds++;
    const role = (el.getAttribute('role') ?? '').trim().toLowerCase();
    add(el, 'background', role === 'img' ? nameOf(el) || null : null, decorativeOf(el), url);
  }

  const siteNames = [
    clean(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')),
    clean(document.querySelector('meta[name="application-name"]')?.getAttribute('content')),
    ...document.title.split(/\s+[|·•–—-]\s+|:\s+/).map(clean),
  ].filter((s) => s.length > 0 && s.length <= 60);

  return { images, siteNames };
}
