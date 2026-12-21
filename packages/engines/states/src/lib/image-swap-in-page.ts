/**
 * Functions that run inside the page via `page.evaluate` for states/alt-not-updated (F20). Each
 * one is self-contained: no imports and no references to module scope. They expect
 * `ensureHelpers(page)` to have run.
 */
import type { PageHelpers } from '@clear-a11y/browser';
import type { ImageRead } from '../rules/alt-not-updated.js';

export interface ImageReadAt extends ImageRead {
  selector: string;
}

declare global {
  interface Window {
    /** The images `readSwapImages` recorded, read again after a press. */
    __clearA11ySwapImages?: HTMLImageElement[];
  }
}

/**
 * The controls (by selector) that sit near an image with alt text: within four levels of the
 * control there is a visible `img` with non-empty alt that isn't inside a link or button (an
 * image inside the pressed control is its name: engine-at's at/name-not-updated reads that).
 */
export function imageSwapControls(args: { selectors: string[]; max: number }): string[] {
  const H = window.__clearA11y as PageHelpers;
  const images = Array.from(document.querySelectorAll('img[alt]')).filter(
    (img) =>
      (img.getAttribute('alt') ?? '').trim() !== '' &&
      !img.closest('a[href], button, [role=button], [role=link], [role=tab]') &&
      H.isVisible(img),
  );
  if (images.length === 0) return [];
  // A wrapper that holds a landmark or a dialog is a page or app shell, not a gallery: a toolbar
  // button ("Search", "Menu") in it opens something else, and pressing it can leave a modal open
  // for the checks that follow.
  const SHELL =
    'main, nav, header, footer, aside, dialog, [role=main], [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [role=dialog]';
  const out: string[] = [];
  for (const selector of args.selectors) {
    if (out.length >= args.max) break;
    const el = H.query(selector);
    // A control that opens a popup (menu, listbox, dialog) does not swap a picture.
    if (!el || el.hasAttribute('aria-haspopup')) continue;
    let a = el.parentElement;
    for (let i = 0; a && a !== document.body && i < 4; a = a.parentElement, i++) {
      const box = a;
      if (box.querySelector(SHELL)) break;
      if (images.some((img) => box.contains(img))) {
        out.push(selector);
        break;
      }
    }
  }
  return out;
}

/**
 * Reads the source and alt text of each image outside links and buttons. With `record`, it first
 * remembers which elements to read, so a later call (after a press) reads the same elements even
 * when their source changed.
 */
export function readSwapImages(record: boolean): ImageReadAt[] {
  const H = window.__clearA11y as PageHelpers;
  if (record || !window.__clearA11ySwapImages) {
    window.__clearA11ySwapImages = Array.from(document.querySelectorAll('img[alt]'))
      .filter((img) => !img.closest('a[href], button, [role=button], [role=link], [role=tab]'))
      .slice(0, 200) as HTMLImageElement[];
  }
  // Visible and on screen: not moved off the page or clipped away by a scrolling ancestor.
  const shown = (el: Element) => {
    if (!el.isConnected || !H.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) return false;
    let a = el.parentElement;
    for (let i = 0; a && i < 8; a = a.parentElement, i++) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const b = a.getBoundingClientRect();
      if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom) {
        return false;
      }
    }
    return true;
  };
  return window.__clearA11ySwapImages.map((img) => ({
    selector: H.selector(img),
    src: img.src || img.currentSrc,
    alt: img.getAttribute('alt') ?? '',
    shown: shown(img),
    loaded: img.complete && img.naturalWidth > 2 && img.naturalHeight > 2,
  }));
}
