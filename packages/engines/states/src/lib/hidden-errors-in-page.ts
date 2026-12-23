/**
 * Functions that run inside the page via `page.evaluate`, for states/error-message-hidden. Each
 * one must be self-contained: no imports and no references to module scope. They expect
 * `ensureHelpers(page)` to have run. The decisions are made outside the page, in
 * `rules/error-message-hidden.ts`.
 */
import type { PageHelpers } from '@clear-a11y/browser';

/** A visible box of text under `aria-hidden="true"`, in a form or just before one. */
export interface HiddenBoxRaw {
  selector: string;
  /** The form the box belongs to. */
  form: string;
  /** The text, spaces collapsed, at most 600 characters. */
  text: string;
  errorBox: boolean;
  referenced: boolean;
  html: string;
}

/**
 * The outermost `aria-hidden="true"` elements on the page that are visible, hold text and no form
 * field, and sit in a visible form or just before one (the form is one of the next four elements
 * beside the box). For each: whether it is marked as an error box (itself, a box inside it, or a
 * box around it up to the form) and whether any element points at it or at an element inside it
 * with `aria-describedby`, `aria-errormessage`, `aria-labelledby` or `aria-details`. When there is
 * at least one box, `exposed` holds the page's text that assistive technology can reach (text
 * outside every `aria-hidden` subtree that isn't `display: none` or `visibility: hidden`, plus
 * `aria-label` and `aria-description` values), lower case, with anything other than letters and
 * digits turned into single spaces, at most 500,000 characters.
 */
export function collectHiddenErrorBoxes(args: { max: number }): {
  boxes: HiddenBoxRaw[];
  exposed: string;
} {
  const H = window.__clearA11y as PageHelpers; // installed by ensureHelpers
  const controlSel =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
  const boxSel =
    '[role="alert"], [aria-live="assertive"], [id*="error" i], [class*="error" i], [id*="invalid" i], [class*="invalid" i], [class*="validation" i], [class*="problem" i]';
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const formOf = (el: Element): HTMLFormElement | null => {
    const inside = el.closest('form');
    if (inside) return inside;
    let s = el.nextElementSibling;
    for (let i = 0; s && i < 4; i++, s = s.nextElementSibling) {
      if (s instanceof HTMLFormElement) return s;
      const nested = s.querySelector('form');
      if (nested) return nested;
    }
    return null;
  };
  const hidden = Array.from(document.querySelectorAll('[aria-hidden="true"]')).filter(
    (el) => !el.parentElement?.closest('[aria-hidden="true"]'),
  );
  const referencedIds = new Set<string>();
  for (const attr of ['aria-describedby', 'aria-errormessage', 'aria-labelledby', 'aria-details']) {
    for (const el of Array.from(document.querySelectorAll(`[${attr}]`))) {
      for (const id of (el.getAttribute(attr) ?? '').split(/\s+/)) if (id) referencedIds.add(id);
    }
  }
  const boxes: HiddenBoxRaw[] = [];
  for (const el of hidden) {
    if (boxes.length >= args.max) break;
    if (el.matches(controlSel) || el.querySelector(controlSel) || !visible(el)) continue;
    const text = clean(el.textContent ?? '');
    if (text === '' || text.length > 600) continue;
    const form = formOf(el);
    if (!form || form.method === 'dialog' || !visible(form)) continue;
    let errorBox = el.matches(boxSel) || el.querySelector(boxSel) !== null;
    for (let p = el.parentElement; !errorBox && p && p !== form; p = p.parentElement) {
      if (p.matches(boxSel)) errorBox = true;
    }
    const referenced = [el, ...Array.from(el.querySelectorAll('[id]'))].some(
      (e) => e.id !== '' && referencedIds.has(e.id),
    );
    boxes.push({
      selector: H.selector(el),
      form: H.selector(form),
      text: text.slice(0, 600),
      errorBox,
      referenced,
      html: H.snippet(el),
    });
  }
  if (boxes.length === 0) return { boxes, exposed: '' };
  const parts: string[] = [];
  let size = 0;
  const shown = new Map<Element, boolean>();
  const reachable = (parent: Element): boolean => {
    const known = shown.get(parent);
    if (known !== undefined) return known;
    const ok =
      !parent.closest('[aria-hidden="true"]') &&
      !['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(parent.tagName) &&
      (typeof parent.checkVisibility !== 'function' ||
        parent.checkVisibility({ visibilityProperty: true }));
    shown.set(parent, ok);
    return ok;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && size < 500_000; n = walker.nextNode()) {
    const parent = n.parentElement;
    const t = n.textContent ?? '';
    if (!parent || t.trim() === '' || !reachable(parent)) continue;
    parts.push(t);
    size += t.length + 1;
  }
  for (const el of Array.from(document.querySelectorAll('[aria-label], [aria-description]'))) {
    if (size >= 500_000) break;
    if (el.closest('[aria-hidden="true"]')) continue;
    const t = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('aria-description') ?? ''}`;
    parts.push(t);
    size += t.length + 1;
  }
  const exposed = parts
    .join(' ')
    .slice(0, 500_000)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return { boxes, exposed: ` ${exposed} ` };
}
