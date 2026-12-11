import type { ElementHandle, Page } from 'playwright';
import type { PageHelpers } from './types.js';

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Installs `window.__clearA11y`.
 */
export function installHelpers(): void {
  // Reinstall over an older copy (same page, earlier version) that lacks the newest helper.
  if (window.__clearA11y && 'inUserAgentShadow' in window.__clearA11y) return;
  const esc = (s: string) =>
    typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/([^\w-])/g, '\\$1');

  const selector = (el: Element): string => {
    if (el === document.documentElement) return 'html';
    if (el === document.body) return 'body';
    const parts: string[] = [];
    let node: Element | null = el;
    while (node && node !== document.documentElement) {
      if (node.id && document.querySelectorAll(`#${esc(node.id)}`).length === 1) {
        parts.unshift(`#${esc(node.id)}`);
        break;
      }
      const tag = node.tagName.toLowerCase();
      const parent: Element | null = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const same = Array.from(parent.children).filter((c) => c.tagName === node!.tagName);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
      node = parent === document.body ? null : parent;
      if (parent === document.body) parts.unshift('body');
    }
    return parts.join(' > ');
  };

  // Path from the top of the element's own shadow root, built like `selector` but scoped to that
  // root, with `:nth-of-type` among the root's top-level children too.
  const pathInShadow = (el: Element, root: ShadowRoot): string => {
    const parts: string[] = [];
    let node: Element | null = el;
    while (node) {
      if (node.id && root.querySelectorAll(`#${esc(node.id)}`).length === 1) {
        parts.unshift(`#${esc(node.id)}`);
        break;
      }
      const tag = node.tagName.toLowerCase();
      const parent: Element | null = node.parentElement;
      const siblings = Array.from(parent ? parent.children : root.children);
      const same = siblings.filter((c) => c.tagName === node!.tagName);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
      node = parent;
    }
    return parts.join(' > ');
  };

  const deepSelector = (el: Element): string => {
    const root = el.getRootNode();
    return root instanceof ShadowRoot
      ? `${deepSelector(root.host)} >>> ${pathInShadow(el, root)}`
      : selector(el);
  };

  const query = (sel: string): Element | null => {
    const [first, ...rest] = sel.split(' >>> ');
    try {
      let el: Element | null = document.querySelector(first as string);
      for (const part of rest) {
        const root: ShadowRoot | null | undefined = el?.shadowRoot;
        if (!root) return null;
        // A path from the top of the root can also match deeper elements; keep the one it names.
        el =
          Array.from(root.querySelectorAll(part)).find((c) => pathInShadow(c, root) === part) ??
          null;
      }
      return el;
    } catch {
      return null;
    }
  };

  // The elements a page may attach a shadow root to (DOM standard, `attachShadow`), besides custom
  // elements. A shadow root on any other host (the fields of a date input, a video's controls) is
  // the browser's own: page scripts can't reach it, but CDP and the accessibility tree do.
  const AUTHOR_SHADOW_HOSTS = new Set([
    'article',
    'aside',
    'blockquote',
    'body',
    'div',
    'footer',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'header',
    'main',
    'nav',
    'p',
    'section',
    'span',
  ]);
  const inUserAgentShadow = (el: Element): boolean => {
    let root = el.getRootNode();
    while (root instanceof ShadowRoot) {
      const host = root.host;
      if (!host.localName.includes('-') && !AUTHOR_SHADOW_HOSTS.has(host.localName)) return true;
      root = host.getRootNode();
    }
    return false;
  };

  const deepActive = (): Element | null => {
    let el: Element | null = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return !el || el === document.body || el === document.documentElement ? null : el;
  };

  const isVisible = (el: Element): boolean => {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0)
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const FOCUSABLE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const isFocusable = (el: Element): boolean => {
    if (!(el instanceof HTMLElement) || !el.matches(FOCUSABLE)) return false;
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) return false;
    return isVisible(el);
  };

  const rect = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  };

  const snippet = (el: Element, max = 200): string => {
    const html = el.outerHTML.replace(/\s+/g, ' ');
    return html.length > max ? `${html.slice(0, max - 1)}…` : html;
  };

  const helpers: PageHelpers = {
    selector,
    deepSelector,
    query,
    deepActive,
    inUserAgentShadow,
    isVisible,
    isFocusable,
    rect,
    snippet,
  };
  Object.defineProperty(window, '__clearA11y', { value: helpers, configurable: true });
}

/** Installs the in-page helpers into the current document (idempotent). */
export async function ensureHelpers(page: Page): Promise<void> {
  await page.evaluate(installHelpers);
}

/**
 * The one shared stable-selector helper: `#id` when unique, otherwise a short CSS path.
 * Every engine uses it so dedupe and benchmark matching line up across engines.
 */
export async function selectorFor(handle: ElementHandle<Element>): Promise<string> {
  const frame = await handle.ownerFrame();
  if (frame) await frame.evaluate(installHelpers);
  return handle.evaluate((el) => window.__clearA11y!.selector(el));
}
