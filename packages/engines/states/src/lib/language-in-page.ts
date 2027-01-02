/**
 * Functions that run inside the page via `page.evaluate`, for language switchers (#209). Each one
 * must be self-contained: no imports and no references to module scope. The readers expect
 * `ensureHelpers(page)` to have run.
 */
import type { PageHelpers } from '@clear-a11y/browser';

/** A control that may switch the page's language: a menu item, a button or a link. */
export interface SwitchControl {
  selector: string;
  /** Accessible name, roughly: `aria-label`, else the text (an option's label). */
  name: string;
  /** The control's own `lang`, or ''. */
  lang: string;
  /** The control's `hreflang`, or ''. */
  hreflang: string;
}

/** An option of a `<select>` that may switch the page's language. `selector` is the select's. */
export interface SelectSwitchControl extends SwitchControl {
  /** The option's index in the select. */
  index: number;
  /** The select's label, `name` and id, which the in-page pattern tested, for the check in Node. */
  tested?: string[];
}

/**
 * Runs in the page: visible controls inside the revealed roots (an opened menu, popover or
 * disclosure) that may switch the language. Buttons, menu items and links that stay on this
 * document (a `#fragment` or `javascript:` link; a link to another address is a page of its own),
 * not submenu triggers, submit buttons, disabled controls or controls with destructive names, and
 * with a name of 40 characters or fewer.
 */
export function readSwitchControlsIn(args: {
  roots: string[];
  max: number;
  destructive: string;
  /** CAPTCHA selector list from `captchaGuard` (#232); controls in or near one are left out. */
  captcha: string;
}): SwitchControl[] {
  const h = window.__clearA11y as PageHelpers;
  // #232: never type into a CAPTCHA, or into any field of a form that holds one.
  const nearCaptcha = (el: Element): boolean => {
    try {
      return !!el.closest(args.captcha) || !!el.closest('form')?.querySelector(args.captcha);
    } catch {
      return true;
    }
  };
  const destructive = new RegExp(args.destructive, 'i');
  const CONTROLS =
    'button, a, input[type=button], [role=button], [role=link], [role=menuitem], [role=menuitemradio], [role=option]';
  const out: SwitchControl[] = [];
  const seen = new Set<Element>();
  for (const sel of args.roots) {
    let root: Element | null = null;
    try {
      root = document.querySelector(sel);
    } catch {
      root = null;
    }
    if (!root) continue;
    const els = [root, ...Array.from(root.querySelectorAll(CONTROLS))].filter((el) =>
      el.matches(CONTROLS),
    );
    for (const el of els) {
      if (out.length >= args.max) return out;
      if (!(el instanceof HTMLElement) || seen.has(el)) continue;
      seen.add(el);
      if (nearCaptcha(el)) continue;
      if ((el.getAttribute('aria-haspopup') ?? 'false') !== 'false') continue;
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
        continue;
      if (el instanceof HTMLButtonElement && el.type !== 'button' && el.form) continue;
      if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) {
        const href = (el.getAttribute('href') ?? '').trim().toLowerCase();
        // A javascript: link runs the page's own switcher; data: and vbscript: links open something else.
        const scheme = ['javascript:', 'data:', 'vbscript:'].find((s) => href.startsWith(s));
        if (!href.startsWith('#') && scheme !== 'javascript:') continue;
      }
      if (!h.isVisible(el)) continue;
      const name = (
        el.getAttribute('aria-label') ||
        (el instanceof HTMLInputElement ? el.value : el.innerText) ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (!name || name.length > 40 || destructive.test(name)) continue;
      out.push({
        selector: h.selector(el),
        name,
        lang: el.getAttribute('lang') ?? '',
        hreflang: el.getAttribute('hreflang') ?? '',
      });
    }
  }
  return out;
}

/**
 * Runs in the page: the options of visible, enabled single `<select>`s that aren't chosen now, in
 * document order (at most `maxSelects` selects and `maxOptions` options each). Disabled options,
 * options with no label, labels over 40 characters and selects with destructive names are left out.
 */
export function readLanguageSelects(args: {
  maxSelects: number;
  maxOptions: number;
  destructive: string;
  /** CAPTCHA selector list from `captchaGuard` (#232); selects in or near one are left out. */
  captcha: string;
}): SelectSwitchControl[] {
  const h = window.__clearA11y as PageHelpers;
  // #232: never type into a CAPTCHA, or into any field of a form that holds one.
  const nearCaptcha = (el: Element): boolean => {
    try {
      return !!el.closest(args.captcha) || !!el.closest('form')?.querySelector(args.captcha);
    } catch {
      return true;
    }
  };
  const destructive = new RegExp(args.destructive, 'i');
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const out: SelectSwitchControl[] = [];
  let selects = 0;
  for (const el of Array.from(document.querySelectorAll('select'))) {
    if (selects >= args.maxSelects) break;
    if (el.multiple || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (nearCaptcha(el)) continue;
    if (!h.isVisible(el)) continue;
    const label = clean(
      Array.from(el.labels ?? [])
        .map((l) => l.textContent)
        .join(' ') || el.getAttribute('aria-label'),
    );
    if (destructive.test(`${label} ${el.name} ${el.id}`)) continue;
    selects++;
    const selector = h.selector(el);
    const options = Array.from(el.options).slice(0, args.maxOptions);
    for (const [index, opt] of options.entries()) {
      if (index === el.selectedIndex || opt.disabled) continue;
      const name = clean(opt.label || opt.text);
      if (!name || name.length > 40) continue;
      out.push({
        selector,
        index,
        name,
        lang: opt.getAttribute('lang') ?? '',
        hreflang: '',
        tested: [label, el.name, el.id],
      });
    }
  }
  return out;
}

/** Runs in the page: the language `<html lang>` names, or ''. */
export function readDocumentLang(): string {
  return document.documentElement.getAttribute('lang') ?? '';
}

/**
 * Runs in the page (no helpers needed): true when an element's own text, read the way the state
 * snapshot reads it (its text nodes joined, spaces collapsed, at most 200 characters), is `sample`.
 * Verifies a language state: the text it switched to is on the page again.
 */
export function ownTextShown(sample: string): boolean {
  const skip = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i] as Element;
    if (skip.has(el.tagName)) continue;
    let own = '';
    for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) own += n.textContent ?? '';
    own = own.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (own && own === sample) return true;
  }
  return false;
}
