/**
 * Functions that run inside the page via `page.evaluate`. Each one must be self-contained:
 * no imports and no references to module scope (they are serialized with `toString`).
 * They rely on `window.__clearA11y` from `ensureHelpers(page)`.
 */
import type { Rect } from '@clear-a11y/core';
import type { IndicatorCss } from '../rules/focus-not-visible-forced-colors.js';
import type { HitSample } from '../rules/focus-obscured.js';
import type { OrderCauseHit } from '../rules/focus-order-backward.js';
import type { NestLevel } from './geometry.js';

/** Everything the engine records about the focused element at one stop. */
export interface ActiveInfo {
  selector: string;
  name: string;
  role: string;
  tag: string;
  /** Page coordinates (client rect + scroll). */
  rect: Rect;
  /** Viewport coordinates. */
  client: Rect;
  visible: boolean;
  /** Visually hidden or too small (< 4 px) to compare focus pixels on. */
  tiny: boolean;
  /**
   * Clipped to nothing: its own `clip` or `clip-path: inset(50%)`, or a parent whose `overflow`
   * leaves no room for it (a collapsed panel). Only set by `describeActive`.
   */
  clipped?: boolean;
  /** `opacity: 0` on the element or a parent. Only set by `describeActive`. */
  transparent?: boolean;
  fixed: boolean;
  region: string;
  rtl: boolean;
  frame: boolean;
  inOverlay: boolean;
  /** elementFromPoint samples: `other` = covered by fixed/sticky author content. */
  hits: HitSample[];
  /**
   * The list items (and `<details>`) that hold the element, outermost first, for the order
   * check's "return from nested content" case. Only set by `describeActive`, and only when any.
   */
  nest?: NestLevel[];
  /**
   * Tab moved focus here and a script removed it before the read: nothing has focus now
   * (failure F55). Only set by a read with `lastFocused` (see `installFocusLog`).
   */
  dropped?: boolean;
  /**
   * The element's focus style signature, read while it has focus: tag, explicit role, classes, its
   * parent's tag and classes, and the computed outline, box shadow, border, colors and text
   * decoration of the element and its `::before` and `::after`. Stops that share it look the same
   * when focused, so `focusStyleKey` groups them (#192 item 4). Only set by `describeActive`.
   */
  focusStyle?: string;
  /**
   * Whether the focused element draws an outline, and has a box shadow or a background color (on
   * itself or its `::before`/`::after`), read while it has focus: the parts forced colors mode
   * keeps or drops (keyboard/focus-not-visible-forced-colors). Only set by `describeActive`.
   */
  indicatorCss?: IndicatorCss;
  /**
   * The browser draws its own focus ring (`outline-style: auto`, read while the element has
   * focus): the user agent picks its colors (keyboard/focus-indicator-contrast leaves it alone).
   * Only set by `describeActive`.
   */
  outlineAuto?: boolean;
}

declare global {
  interface Window {
    __ca11yFocusLog?: { first: Element | null; last: Element | null };
  }
}

/**
 * Records the elements that received focus since the walker last cleared the log (right before
 * each Tab press). A capture listener on `window` runs before handlers on the element or the
 * document, so the element Tab reached is logged even when its own `focus` handler removes or
 * moves focus at once (Chromium then never fires `focusin` for it). Idempotent.
 */
export function installFocusLog(): void {
  if (window.__ca11yFocusLog) return;
  const log: { first: Element | null; last: Element | null } = { first: null, last: null };
  window.__ca11yFocusLog = log;
  window.addEventListener(
    'focus',
    (e) => {
      const t = e.composedPath()[0];
      if (!(t instanceof Element) || t.hasAttribute('data-clear-a11y-sentinel')) return;
      log.first ??= t;
      log.last = t;
    },
    true,
  );
}

/**
 * Empties the focus log. The walker calls it right before each Tab press. Returns the selector of
 * the element that has focus now (null for none), so the walker can see focus that a script moved
 * after its last read (a blur handler that puts focus back a moment later).
 */
export function clearFocusLog(): string | null {
  const log = window.__ca11yFocusLog;
  if (log) {
    log.first = null;
    log.last = null;
  }
  const h = window.__clearA11y;
  const active = h?.deepActive() ?? null;
  return active && h ? h.deepSelector(active) : null;
}

/** Selector of the element that has focus now (as `describeActive` builds it), or null for none. */
export function focusedSelector(): string | null {
  const h = window.__clearA11y;
  const active = h?.deepActive() ?? null;
  return active && h ? h.deepSelector(active) : null;
}

/** True when the element `selector` names has focus now. */
export function hasFocus(selector: string): boolean {
  const h = window.__clearA11y;
  const active = h?.deepActive() ?? null;
  return !!active && !!h && h.deepSelector(active) === selector;
}

/** Options for `describeActive`. A plain string or null is the overlay selector alone. */
export interface DescribeOptions {
  /** Selector of the open overlay, so the element can be marked `inOverlay`. */
  overlay: string | null;
  /** Wait one macrotask first, so focus handlers that defer their work with `setTimeout(0)` ran. */
  settle?: boolean;
  /**
   * When nothing has focus, describe the element Tab reached instead (the first one logged by
   * `installFocusLog` since the log was cleared; the last one if the first is gone), marked
   * `dropped`. Frames are left out: focus inside one isn't seen from here.
   */
  lastFocused?: boolean;
}

/**
 * Describes the deepest focused element, or null when focus is on body / outside the document.
 * With `lastFocused`, an element that received focus and lost it again is described as `dropped`.
 */
export async function describeActive(
  arg: string | null | DescribeOptions,
): Promise<ActiveInfo | null> {
  const opts: DescribeOptions = arg !== null && typeof arg === 'object' ? arg : { overlay: arg };
  const overlaySelector = opts.overlay;
  if (opts.settle) await new Promise((resolve) => setTimeout(resolve, 0));
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  let el = h.deepActive();
  let dropped = false;
  if (!el && opts.lastFocused) {
    const log = window.__ca11yFocusLog;
    const usable = (e: Element | null | undefined): e is Element =>
      !!e && e.isConnected && e.tagName !== 'IFRAME' && e.tagName !== 'FRAME';
    const logged = usable(log?.first) ? log.first : usable(log?.last) ? log.last : null;
    if (logged) {
      el = logged;
      dropped = true;
    }
  }
  if (!el) return null;

  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (e: Element): string => {
    const label = clean(e.getAttribute('aria-label'));
    if (label) return label;
    const by = e.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    const labels = (e as HTMLInputElement).labels;
    if (labels && labels.length) {
      const t = clean(Array.from(labels, (l) => l.textContent).join(' '));
      if (t) return t;
    }
    const text = clean((e as HTMLElement).innerText ?? e.textContent);
    if (text) return text;
    return clean(
      e.getAttribute('title') ??
        e.getAttribute('alt') ??
        e.getAttribute('placeholder') ??
        (e as HTMLInputElement).value,
    );
  };
  const roleOf = (e: Element): string => {
    const explicit = e.getAttribute('role');
    if (explicit) return explicit.split(/\s+/)[0] as string;
    const tag = e.tagName.toLowerCase();
    if (tag === 'a' && e.hasAttribute('href')) return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const type = (e as HTMLInputElement).type;
      if (['checkbox', 'radio', 'range'].includes(type)) return type === 'range' ? 'slider' : type;
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      return 'textbox';
    }
    if ((e as HTMLElement).isContentEditable) return 'textbox';
    return tag;
  };

  const r = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const clipped =
    (style.clip !== 'auto' && style.clip !== '' && style.position === 'absolute') ||
    style.clipPath === 'inset(50%)';
  const visible = h.isVisible(el) && r.width > 0 && r.height > 0;
  const tiny = !visible || clipped || r.width < 4 || r.height < 4;

  // A parent whose overflow leaves no room for the element (a collapsed panel with
  // `max-height: 0; overflow: hidden`). Follows the containing blocks: an absolutely positioned
  // element isn't clipped by a static parent, and nothing above a fixed one clips it.
  let boxClipped = false;
  if (!clipped && r.width > 0 && r.height > 0) {
    let left = r.left;
    let top = r.top;
    let right = r.right;
    let bottom = r.bottom;
    let position = style.position;
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      if (position === 'fixed') break;
      const s = getComputedStyle(n);
      const positioned = s.position !== 'static' || s.transform !== 'none';
      if (position === 'absolute' && !positioned) continue;
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = n.getBoundingClientRect();
        left = Math.max(left, b.left);
        top = Math.max(top, b.top);
        right = Math.min(right, b.right);
        bottom = Math.min(bottom, b.bottom);
        if (right - left < 1 || bottom - top < 1) {
          boxClipped = true;
          break;
        }
      }
      position = s.position === 'static' && positioned ? 'relative' : s.position;
    }
  }
  let transparent = false;
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (Number(getComputedStyle(n).opacity) === 0) {
      transparent = true;
      break;
    }
  }

  let fixedEl: Element | null = null;
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const p = getComputedStyle(n).position;
    if (p === 'fixed' || p === 'sticky') {
      fixedEl = n;
      break;
    }
  }
  const landmark = el.closest(
    'dialog, [role=dialog], [role=alertdialog], header, nav, main, aside, footer, [role=banner], [role=navigation], [role=main], [role=complementary], [role=contentinfo], [role=search]',
  );
  const region = fixedEl
    ? `fixed:${h.deepSelector(fixedEl)}`
    : landmark
      ? `${landmark.tagName.toLowerCase()}:${h.deepSelector(landmark)}`
      : '';

  const overlay = overlaySelector ? h.query(overlaySelector) : null;
  const inOverlay = !!overlay && (overlay === el || overlay.contains(el));

  // Is the element entirely covered by fixed/sticky author content (2.4.11)?
  const hits: HitSample[] = [];
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const x0 = Math.max(r.left, 0);
  const x1 = Math.min(r.right, vw);
  const y0 = Math.max(r.top, 0);
  const y1 = Math.min(r.bottom, vh);
  if (!tiny && x1 - x0 >= 2 && y1 - y0 >= 2) {
    const root = el.getRootNode() as Document | ShadowRoot;
    const inFixed = (n: Element | null) => {
      for (let m = n; m && m !== document.documentElement; m = m.parentElement) {
        const p = getComputedStyle(m).position;
        if (p === 'fixed' || p === 'sticky') return true;
      }
      return false;
    };
    const labels = Array.from((el as HTMLInputElement).labels ?? []);
    for (const fy of [0.15, 0.5, 0.85]) {
      for (const fx of [0.15, 0.5, 0.85]) {
        const x = x0 + (x1 - x0) * fx;
        const y = y0 + (y1 - y0) * fy;
        const hit = root.elementFromPoint(x, y);
        const self =
          !hit ||
          hit === el ||
          el.contains(hit) ||
          hit.contains(el) ||
          labels.some((l) => l === hit || l.contains(hit));
        hits.push(!self && inFixed(hit) && !(fixedEl && fixedEl.contains(hit)) ? 'other' : 'self');
      }
    }
  }

  // The list items that hold the element (nested navigation), outermost first.
  const nest: NestLevel[] = [];
  for (let n: Element | null = el, child: Element = el; n && n !== document.body;) {
    if (n.matches('li, [role=listitem], [role=treeitem], details')) {
      const parent = n.parentElement;
      nest.unshift({
        item: h.deepSelector(n),
        list: parent ? h.deepSelector(parent) : '',
        pos: parent ? Array.prototype.indexOf.call(parent.children, n) : 0,
        branch: n === el ? -1 : Array.prototype.indexOf.call(n.children, child),
      });
    }
    child = n;
    n = n.parentElement;
  }

  // The focus style signature (#192 item 4): what a focused element of this kind looks like.
  const classes = (e: Element | null) =>
    e ? `${e.tagName.toLowerCase()}.${Array.from(e.classList).sort().join('.')}` : '';
  const sides = (s: CSSStyleDeclaration) =>
    [
      s.borderTopStyle,
      s.borderTopWidth,
      s.borderTopColor,
      s.borderRightColor,
      s.borderBottomStyle,
      s.borderBottomWidth,
      s.borderBottomColor,
      s.borderLeftColor,
    ].join(' ');
  const pseudo = (which: '::before' | '::after') => {
    const p = getComputedStyle(el, which);
    return p.content === 'none' || p.content === 'normal'
      ? ''
      : [p.content, p.outlineStyle, p.outlineColor, p.boxShadow, sides(p), p.backgroundColor].join(
          ' ',
        );
  };
  const focusStyle = [
    classes(el),
    el.getAttribute('role') ?? '',
    classes(el.parentElement),
    style.outlineStyle,
    style.outlineWidth,
    style.outlineColor,
    style.outlineOffset,
    style.boxShadow,
    sides(style),
    style.backgroundColor,
    style.color,
    style.textDecorationLine,
    pseudo('::before'),
    pseudo('::after'),
  ]
    .join('|')
    .slice(0, 1000);

  // What forced colors mode keeps (an outline, in any color) and drops (box shadows, background
  // colors). Computed colors are `rgb(...)`, `rgba(..., a)` or a color function with `/ a`.
  const opaque = (c: string) => {
    if (!c || c === 'transparent') return false;
    const slash = c.lastIndexOf('/');
    const comma = c.lastIndexOf(',');
    const cut = slash >= 0 ? slash : c.startsWith('rgba(') || c.startsWith('hsla(') ? comma : -1;
    if (cut < 0) return true;
    const alpha = Number.parseFloat(c.slice(cut + 1));
    return alpha !== 0;
  };
  const drawn = (which: '::before' | '::after') => {
    const p = getComputedStyle(el, which);
    return p.content === 'none' || p.content === 'normal' ? null : p;
  };
  const parts = [style, drawn('::before'), drawn('::after')].filter(
    (p): p is CSSStyleDeclaration => p !== null,
  );
  const indicatorCss = {
    outline:
      style.outlineStyle !== 'none' &&
      style.outlineStyle !== 'hidden' &&
      Number.parseFloat(style.outlineWidth) > 0,
    shadow: parts.some((p) => p.boxShadow !== '' && p.boxShadow !== 'none'),
    background: parts.some((p) => opaque(p.backgroundColor)),
  };

  return {
    // Unique across shadow roots: two instances of one component must never share a stop selector.
    selector: h.deepSelector(el),
    name: nameOf(el).slice(0, 120),
    role: roleOf(el),
    tag: el.tagName.toLowerCase(),
    rect: { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height },
    client: { x: r.x, y: r.y, width: r.width, height: r.height },
    visible,
    tiny,
    clipped: clipped || boxClipped,
    transparent,
    fixed: !!fixedEl,
    region,
    rtl: style.direction === 'rtl',
    frame: el.tagName === 'IFRAME' || el.tagName === 'FRAME',
    inOverlay,
    hits,
    ...(nest.length ? { nest } : {}),
    ...(dropped ? { dropped: true } : {}),
    focusStyle,
    indicatorCss,
    outlineAuto: style.outlineStyle === 'auto',
  };
}

/**
 * Moves the sequential focus navigation starting point to the top of the document: focus a
 * temporary element placed first in <body>, then remove it. Returns false when that is not
 * possible (for example, the rest of the page is inert behind a modal dialog).
 */
export function resetFocusToTop(): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body) active.blur();
  const s = document.createElement('span');
  s.tabIndex = -1;
  s.setAttribute('data-clear-a11y-sentinel', '');
  s.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;overflow:hidden;';
  document.body.prepend(s);
  s.focus({ preventScroll: true });
  const ok = document.activeElement === s;
  s.remove();
  return ok;
}

/** True when the page renders in forced colors mode (a contrast theme, or emulated). */
export function forcedColorsActive(): boolean {
  return window.matchMedia('(forced-colors: active)').matches;
}

/** Disables transitions/animations and hides the caret so focus screenshots are stable. */
export function installStableStyles(): void {
  if (document.getElementById('clear-a11y-keyboard-style')) return;
  const style = document.createElement('style');
  style.id = 'clear-a11y-keyboard-style';
  style.textContent =
    '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; caret-color: transparent !important; }';
  document.head.appendChild(style);
}

/** Blurs the focused element. Returns false when a blur handler immediately took focus back. */
export function blurActive(selector: string): boolean {
  const h = window.__clearA11y;
  const el = (h?.deepActive() ?? null) as HTMLElement | null;
  if (!el) return true;
  el.blur();
  const now = h?.deepActive() ?? null;
  return !(now && h?.deepSelector(now) === selector);
}

/** Re-focuses an element by selector (after a blur). Returns true when it has focus again. */
export function refocus(selector: string): boolean {
  const h = window.__clearA11y;
  const el = (h?.query(selector) ?? null) as HTMLElement | null;
  if (!el) return false;
  el.focus({ preventScroll: true });
  return h?.deepActive() === el;
}

/** Focuses the element and lets the browser scroll it into view, as sequential navigation does. */
export function focusInView(selector: string): boolean {
  const h = window.__clearA11y;
  const el = (h?.query(selector) ?? null) as HTMLElement | null;
  if (!el) return false;
  el.focus();
  return h?.deepActive() === el;
}

/**
 * Number of elements Tab can reach (visible, enabled, tabIndex >= 0, not inert). Light DOM only.
 * `listTabbable` uses the same filter; keep them in step.
 */
export function countTabbable(): number {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const all = document.querySelectorAll<HTMLElement>(
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]',
  );
  let n = 0;
  for (const el of Array.from(all)) {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) continue;
    if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
    if (el.closest('[inert]')) continue;
    if (!h.isVisible(el)) continue;
    n++;
  }
  return n;
}

/** What `listTabbable` found: the light-DOM tabbable elements, and whether shadow roots hold more. */
export interface TabbableList {
  /** Selectors (`h.selector`, as `describeActive` builds them) of the light-DOM tabbable elements. */
  selectors: string[];
  /**
   * Named radio groups (same name, same form), one list of selectors each. Tab stops on one radio
   * per group, so a group counts as seen when any of its radios was a stop.
   */
  radioGroups: string[][];
  /** True when any open shadow root in the document holds a tabbable element. */
  inShadow: boolean;
}

/**
 * The elements `countTabbable` counts, as selectors that compare with walk stop selectors, plus
 * whether any open shadow root (searched recursively) holds a tabbable element. Keep the filter
 * identical to `countTabbable`'s.
 */
export function listTabbable(): TabbableList {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const TABBABLE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const tabbable = (el: HTMLElement): boolean => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
    if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
    if (el.closest('[inert]')) return false;
    return h.isVisible(el);
  };
  const selectors: string[] = [];
  const groups = new Map<string, string[]>();
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(TABBABLE))) {
    if (!tabbable(el)) continue;
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
      const formKey = el.form ? h.selector(el.form) : '';
      const key = JSON.stringify([formKey, el.name]);
      groups.set(key, [...(groups.get(key) ?? []), h.selector(el)]);
      continue;
    }
    selectors.push(h.selector(el));
  }
  const shadowHasTabbable = (root: Document | ShadowRoot): boolean => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const shadow = el.shadowRoot;
      if (!shadow) continue;
      if (Array.from(shadow.querySelectorAll<HTMLElement>(TABBABLE)).some(tabbable)) return true;
      if (shadowHasTabbable(shadow)) return true;
    }
    return false;
  };
  return { selectors, radioGroups: [...groups.values()], inShadow: shadowHasTabbable(document) };
}

/**
 * The elements `listTabbable` lists, in document order, with one radio per named group (the
 * checked one, else the first) where the group's first radio is: the order Tab follows when no
 * positive `tabindex` changes it. Light DOM only. For going on past a Tab loop (`nextAfterLoop`).
 * Keep the filter identical to `listTabbable`'s.
 */
export function tabbableOrder(): string[] {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const TABBABLE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const out: string[] = [];
  const groups = new Map<string, { at: number; checked: boolean }>();
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(TABBABLE))) {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) continue;
    if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
    if (el.closest('[inert]')) continue;
    if (!h.isVisible(el)) continue;
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
      const key = JSON.stringify([el.form ? h.selector(el.form) : '', el.name]);
      const group = groups.get(key);
      if (!group) {
        groups.set(key, { at: out.length, checked: el.checked });
        out.push(h.selector(el));
      } else if (el.checked && !group.checked) {
        out[group.at] = h.selector(el);
        group.checked = true;
      }
      continue;
    }
    out.push(h.selector(el));
  }
  return out;
}

/**
 * Moves the place Tab continues from to just before `selector`, so the next Tab press reaches it
 * as a person's would (`:focus-visible` included): focuses a temporary element placed right
 * before it, then removes it, as `resetFocusToTop` does at the top. Meanwhile the page's `blur`
 * and `focusout` handlers aren't called, and its `focus` and `focusin` handlers never see the
 * temporary element, so a Tab loop whose blur handlers put focus back can't pull focus in again.
 * Used only to go on past a Tab loop nobody can leave. Returns false when the element is gone or
 * the temporary element couldn't take focus.
 */
export function startBefore(selector: string): boolean {
  const h = window.__clearA11y;
  const el = h?.query(selector) ?? null;
  if (!h || !el || !el.parentNode) return false;
  const s = document.createElement('span');
  s.tabIndex = -1;
  s.setAttribute('data-clear-a11y-sentinel', '');
  s.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;';
  const quiet = (e: Event) => {
    if (e.type === 'blur' || e.type === 'focusout' || e.composedPath()[0] === s) {
      e.stopImmediatePropagation();
    }
  };
  const types = ['blur', 'focusout', 'focus', 'focusin'];
  for (const t of types) window.addEventListener(t, quiet, true);
  let ok = false;
  try {
    el.before(s);
    s.focus({ preventScroll: true });
    ok = h.deepActive() === s;
    s.remove();
  } finally {
    for (const t of types) window.removeEventListener(t, quiet, true);
  }
  return ok;
}

/** A frame in the top document with a negative tabindex (`framesOutOfTabOrder`). */
export interface FrameCandidate {
  selector: string;
  tabIndex: number;
  /** The frame or an ancestor has `inert`, or an open modal dialog that doesn't hold it blocks it. */
  inert: boolean;
  /**
   * Rendered, larger than 1x1 CSS px, not see-through (no `opacity: 0` on it or an ancestor) and
   * not placed outside the page (off-screen helper frames).
   */
  visible: boolean;
  /** `title` or `aria-label`, for the message. */
  name: string;
  html: string;
}

/**
 * The `iframe` and `frame` elements in the top document whose tabindex is negative, which takes
 * their whole document out of the page's Tab order (W3C ACT akn7bn). Light DOM only, at most 20
 * (`truncated` when there were more).
 */
export function framesOutOfTabOrder(): { frames: FrameCandidate[]; truncated: boolean } {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const pageWidth = document.documentElement.scrollWidth;
  const pageHeight = document.documentElement.scrollHeight;
  const shown = (f: HTMLElement): boolean => {
    const r = f.getBoundingClientRect();
    if (!h.isVisible(f) || r.width <= 1 || r.height <= 1) return false;
    const check = (f as { checkVisibility?: (o: object) => boolean }).checkVisibility;
    if (check && !check.call(f, { opacityProperty: true, visibilityProperty: true })) return false;
    const left = r.left + window.scrollX;
    const top = r.top + window.scrollY;
    return left + r.width > 0 && top + r.height > 0 && left < pageWidth && top < pageHeight;
  };
  let modal: Element | null = null;
  try {
    modal = document.querySelector('dialog:modal');
  } catch {
    // `:modal` not supported: no modal blocks anything.
  }
  const all = Array.from(
    document.querySelectorAll<HTMLElement>('iframe[tabindex], frame[tabindex]'),
  ).filter((f) => f.tabIndex < 0);
  const frames = all.slice(0, 20).map((f) => ({
    selector: h.selector(f),
    tabIndex: f.tabIndex,
    inert: !!f.closest('[inert]') || (!!modal && !modal.contains(f)),
    visible: shown(f),
    name: (f.getAttribute('title') ?? f.getAttribute('aria-label') ?? '').trim(),
    html: h.snippet(f),
  }));
  return { frames, truncated: all.length > frames.length };
}

/** What `frameTabbable` found in one frame's document. */
export interface FrameTabbable {
  /** Visible elements in the frame document's own Tab order. */
  count: number;
  /** Short descriptions of the first three ("button \"Zoom in\""), for the message. */
  examples: string[];
}

/**
 * Runs inside a frame's document (no helpers there): the visible, enabled elements with
 * `tabIndex >= 0` that aren't inert, the ones Tab would reach if the frame were in the page's Tab
 * order. Frames inside the frame aren't counted. Keep the filter in step with `countTabbable`.
 */
export function frameTabbable(): FrameTabbable {
  const TABBABLE =
    'a[href], area[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const examples: string[] = [];
  let count = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(TABBABLE))) {
    // `:disabled` also covers controls inside a disabled fieldset.
    if (el.tabIndex < 0 || el.matches(':disabled')) continue;
    if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') continue;
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'hidden') continue;
    if (el.closest('[inert]')) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0)
      continue;
    const check = (el as { checkVisibility?: (o: object) => boolean }).checkVisibility;
    if (check && !check.call(el, { opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    count++;
    if (examples.length < 3) {
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      examples.push(`${el.tagName.toLowerCase()}${text ? ` "${text}"` : ''}`);
    }
  }
  return { count, examples };
}

/**
 * For each selector, the open modal dialog that holds the element: its index among the page's open
 * modal dialogs (the innermost when they nest), or null when it is in none or is gone. An open
 * modal dialog is a `<dialog>` opened with `showModal()` (`:modal`), or a visible element with
 * role `dialog` or `alertdialog` and `aria-modal="true"`. Feeds `walkGap` (#196).
 */
export function openModalOf(selectors: readonly string[]): (number | null)[] {
  const h = window.__clearA11y;
  if (!h) return selectors.map(() => null);
  const modals: Element[] = [];
  try {
    modals.push(...Array.from(document.querySelectorAll('dialog:modal')));
  } catch {
    // `:modal` not supported: only ARIA modals count.
  }
  for (const el of Array.from(
    document.querySelectorAll(
      '[role=dialog][aria-modal=true], [role=alertdialog][aria-modal=true]',
    ),
  )) {
    if (el instanceof HTMLElement && !modals.includes(el) && h.isVisible(el)) modals.push(el);
  }
  return selectors.map((s) => {
    const el = h.query(s);
    if (!el) return null;
    let best: number | null = null;
    modals.forEach((m, i) => {
      if (!m.contains(el)) return;
      if (best === null || (modals[best] as Element).contains(m)) best = i;
    });
    return best;
  });
}

/** True when `selector` is inside an open modal dialog that has a button-like control. */
export function inModalWithCloseControl(selector: string): boolean {
  const el = window.__clearA11y?.query(selector) ?? null;
  const dialog = el?.closest(
    'dialog[open], [role=dialog][aria-modal=true], [role=alertdialog][aria-modal=true]',
  );
  if (!dialog) return false;
  return !!dialog.querySelector(
    'button, [role=button], input[type=button], input[type=submit], a[href]',
  );
}

/** Page facts for skip-link checks. */
export interface PageStructure {
  hasMainLandmark: boolean;
  hasHeadings: boolean;
}

export function pageStructure(): PageStructure {
  return {
    hasMainLandmark: !!document.querySelector('main, [role=main]'),
    hasHeadings: !!document.querySelector('h1, h2, h3, h4, h5, h6, [role=heading]'),
  };
}

/**
 * True when a heading comes after the element at `selector` in document order (or inside it), so
 * heading navigation can jump past what starts there. Headings before it, or around it (a logo
 * link inside the site's `h1`), don't help. Headings hidden from everyone (display: none,
 * visibility: hidden) don't count; visually hidden ones do, since screen readers reach them.
 */
export function headingAfter(selector: string): boolean {
  const start = window.__clearA11y?.query(selector) ?? null;
  if (!start) return false;
  return Array.from(
    document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [role=heading]'),
  ).some((h) => {
    if (h.contains(start)) return false;
    const after =
      start.contains(h) || !!(start.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!after) return false;
    const visible = (h as HTMLElement & { checkVisibility?: (o: object) => boolean })
      .checkVisibility;
    if (visible) return visible.call(h, { visibilityProperty: true });
    const style = getComputedStyle(h);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

/**
 * Facts per stop for `leadingBlockLength`: whether it sits in navigation markup, whether it's a
 * link or select, and how much visible text separates it from the previous stop in the list.
 * Mirrors `LeadingStopFacts` in rules/skip-link-missing.ts (page scripts can't import).
 */
export function leadingStopFacts(
  selectors: string[],
): { inNav: boolean; linkLike: boolean; gapChars: number | null }[] {
  const NAV = 'nav, header, [role=navigation], [role=banner]';
  const SKIP_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  /** Visible text strictly between `a` and `b` (a before b in the document), capped. */
  const textBetween = (a: Element, b: Element): number => {
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
    // Start at a's last descendant, so the walk begins right after a's own text.
    let last: Node = a;
    while (last.lastChild) last = last.lastChild;
    walker.currentNode = last;
    let text = '';
    for (let n = walker.nextNode(); n && text.length <= 200; n = walker.nextNode()) {
      if (b.contains(n) || !!(b.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING))
        break;
      if (a.contains(n)) continue;
      const parent = n.parentElement;
      if (!parent || SKIP_PARENTS.has(parent.tagName)) continue;
      const check = (parent as HTMLElement & { checkVisibility?: (o: object) => boolean })
        .checkVisibility;
      if (check && !check.call(parent, { visibilityProperty: true })) continue;
      text += n.textContent ?? '';
    }
    return text.replace(/\s+/g, ' ').trim().length;
  };
  const els = selectors.map((s) => window.__clearA11y?.query(s) ?? null);
  return els.map((el, i) => {
    if (!el) return { inNav: false, linkLike: false, gapChars: null };
    const prev = i > 0 ? els[i - 1] : null;
    let gapChars: number | null = null;
    if (prev && prev !== el && !prev.contains(el) && !el.contains(prev)) {
      const forward = !!(prev.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      gapChars = forward ? textBetween(prev, el) : null;
    }
    return {
      inNav: !!el.closest(NAV),
      linkLike: el.matches('a[href], area[href], select'),
      gapChars,
    };
  });
}

/**
 * Document-order positions of the block's stops (in order; -1 for a stop in a shadow root or a
 * frame) and of each `main` landmark shown on the page (its first and last element), for
 * `landmarkAfterBlock`.
 */
export function blockPositions(selectors: string[]): {
  stops: number[];
  mains: { start: number; end: number }[];
} {
  const order = new Map<Node, number>();
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
  let i = 0;
  for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) order.set(n, i++);
  const stops: number[] = [];
  for (const s of selectors) {
    const el = window.__clearA11y?.query(s) ?? null;
    stops.push((el ? order.get(el) : undefined) ?? -1);
  }
  const mains: { start: number; end: number }[] = [];
  for (const m of Array.from(document.querySelectorAll<HTMLElement>('main, [role=main]'))) {
    const check = (m as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    const shown = check
      ? check.call(m, { visibilityProperty: true })
      : getComputedStyle(m).display !== 'none' && getComputedStyle(m).visibility !== 'hidden';
    if (!shown) continue;
    let last: Element = m;
    while (last.lastElementChild) last = last.lastElementChild;
    const start = order.get(m);
    const end = order.get(last);
    if (start !== undefined && end !== undefined) mains.push({ start, end });
  }
  return { stops, mains };
}

/**
 * Facts for `contentFirst`: how much content text comes before the first Tab stop, and whether
 * that stop is a navigation link. Text in navigation, banner, footer, complementary, search,
 * dialog and alert markup, hidden text, and text in anything fixed or sticky on screen (cookie
 * bars, promos) don't count. When the page has a `main` landmark, only text inside it counts.
 * Mirrors `ContentFirstFacts` in rules/skip-link-missing.ts.
 */
export function leadContentFacts(selector: string): {
  leadTextChars: number;
  firstStopInNav: boolean;
} {
  const first = window.__clearA11y?.query(selector) ?? null;
  if (!first) return { leadTextChars: 0, firstStopInNav: false };
  const NOT_CONTENT =
    'nav, header, footer, aside, [role=navigation], [role=banner], [role=contentinfo], [role=complementary], [role=search], dialog, [role=dialog], [role=alertdialog], [role=alert], [role=status], [aria-hidden=true]';
  const SKIP_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  const pinned = new Map<Element, boolean>();
  const isPinned = (el: Element | null): boolean => {
    if (!el || el === document.body || el === document.documentElement) return false;
    const known = pinned.get(el);
    if (known !== undefined) return known;
    const position = getComputedStyle(el).position;
    const result = position === 'fixed' || position === 'sticky' || isPinned(el.parentElement);
    pinned.set(el, result);
    return result;
  };
  const main = Array.from(document.querySelectorAll('main, [role=main]')).find((m) => {
    const check = (m as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    return check ? check.call(m, { visibilityProperty: true }) : true;
  });
  const root = main ?? document.body;
  if (!root) return { leadTextChars: 0, firstStopInNav: false };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let n = walker.nextNode(); n && text.length <= 400; n = walker.nextNode()) {
    if (
      first.contains(n) ||
      !!(first.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
      break;
    const parent = n.parentElement;
    if (!parent || SKIP_PARENTS.has(parent.tagName) || parent.closest(NOT_CONTENT)) continue;
    const check = (parent as HTMLElement & { checkVisibility?: (o: object) => boolean })
      .checkVisibility;
    if (check && !check.call(parent, { visibilityProperty: true })) continue;
    if (isPinned(parent)) continue;
    text += ` ${n.textContent ?? ''}`;
  }
  return {
    leadTextChars: text.replace(/\s+/g, ' ').trim().length,
    firstStopInNav: !!first.closest('nav, header, [role=navigation], [role=banner]'),
  };
}

/**
 * Facts for `isBlockToggleCandidate` about the control at `selector`, given the stops of the block
 * after it, plus which of those stops sit in the element its `aria-controls` names (all false when
 * it names none). Mirrors `ToggleFacts` in rules/skip-link-missing.ts.
 */
export function toggleFacts([selector, block]: readonly [string, string[]]): {
  name: string;
  pressable: boolean;
  expanded: string | null;
  controlsBlock: boolean;
  controlled: boolean[];
} | null {
  const el = window.__clearA11y?.query(selector) ?? null;
  if (!el) return null;
  const pressable =
    el.matches('button, [role=button], input[type=button]') ||
    (el instanceof HTMLAnchorElement && (el.getAttribute('href') ?? '').startsWith('#'));
  const regions = (el.getAttribute('aria-controls') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id))
    .filter((r): r is HTMLElement => !!r);
  const controlled = block.map((s) => {
    const stop = window.__clearA11y?.query(s) ?? null;
    return !!stop && regions.some((r) => r.contains(stop));
  });
  return {
    name: (
      el.getAttribute('aria-label') ||
      (el instanceof HTMLInputElement ? el.value : '') ||
      (el as HTMLElement).innerText ||
      el.textContent ||
      ''
    )
      .trim()
      .slice(0, 200),
    pressable,
    expanded: el.getAttribute('aria-expanded'),
    controlsBlock: controlled[0] === true,
    controlled,
  };
}

/**
 * The finding target for a navigation block: the navigation container around its first stop, or
 * else the nearest element that holds all its stops.
 */
export function blockContainer(selectors: string[]): string | null {
  const els = selectors
    .map((s) => window.__clearA11y?.query(s) ?? null)
    .filter((el): el is Element => !!el);
  const first = els[0];
  if (!first) return null;
  const nav = first.closest('nav, header, [role=navigation], [role=banner]');
  if (nav) return window.__clearA11y?.selector(nav) ?? null;
  const holdsAll = (c: Element) => els.every((el) => c.contains(el));
  let common: Element | null = first.parentElement;
  while (common && !holdsAll(common)) common = common.parentElement;
  return common ? (window.__clearA11y?.selector(common) ?? null) : null;
}

/**
 * Where Tab goes after the skip link to `#id` is followed: the index of the first stop inside or
 * after the target (-1 when none), and whether that stop is past the target while the target
 * holds visible text, i.e. the user went through the content to reach it.
 */
export function landingIndex([id, selectors]: readonly [string, string[]]): {
  landing: number;
  pastContent: boolean;
} {
  const target = document.getElementById(id) || document.getElementsByName(id)[0];
  if (!target) return { landing: -1, pastContent: false };
  let inside = false;
  const landing = selectors.findIndex((s) => {
    const el = window.__clearA11y?.query(s) ?? null;
    if (!el) return false;
    inside = el === target || target.contains(el);
    return inside || !!(target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  const text = ((target as HTMLElement).innerText ?? '').trim();
  return { landing, pastContent: landing >= 0 && !inside && text.length > 0 };
}

/** The shared selector of the document element: page-level findings (axe `bypass`) target it. */
export function documentSelector(): string {
  return window.__clearA11y?.selector(document.documentElement) ?? 'html';
}

/** Facts about one in-page link (skip-link candidate). */
export interface LinkInfo {
  href: string | null;
  /** A button (`button`, `[role=button]`, `input[type=button]`): a scripted skip control. */
  isButton: boolean;
  name: string;
  /** Selector of the nearest nav/header container, used as a finding target. */
  navContainer: string | null;
}

export function linkInfo(selector: string): LinkInfo | null {
  const el = window.__clearA11y?.query(selector) ?? null;
  if (!el) return null;
  const nav = el.closest('nav, header, [role=navigation], [role=banner]');
  return {
    href: el.tagName === 'A' ? el.getAttribute('href') : null,
    isButton: el.matches('button, [role=button], input[type=button]'),
    name: (
      el.getAttribute('aria-label') ||
      (el instanceof HTMLInputElement ? el.value : '') ||
      (el as HTMLElement).innerText ||
      el.textContent ||
      ''
    ).trim(),
    navContainer: nav ? (window.__clearA11y?.selector(nav) ?? null) : null,
  };
}

/** The page address without its fragment, and the fragment: to see what pressing a control did. */
export function locationState(): { page: string; hash: string } {
  return { page: location.href.replace(/#.*$/, ''), hash: location.hash };
}

/**
 * True when pressing the button at `selector` can't submit a form or follow a link to another
 * page: a `type=button` button, a submit button outside any form, `input[type=button]`, or a
 * `[role=button]` that isn't a link to another address.
 */
export function safeToPress(selector: string): boolean {
  const el = window.__clearA11y?.query(selector) ?? null;
  if (!el) return false;
  if (el instanceof HTMLButtonElement) return el.type === 'button' || !el.form;
  if (el instanceof HTMLInputElement) return el.type === 'button';
  if (el instanceof HTMLAnchorElement && el.hasAttribute('href'))
    return (el.getAttribute('href') ?? '').startsWith('#');
  return el.getAttribute('role') === 'button';
}

/**
 * After a skip button at `selector` was pressed: the id of where it sent the user, from the
 * element it focused or the fragment it navigated to (only when the fragment changed from
 * `hashBefore`). `null` when it did neither, or the place has no id to measure from.
 */
export function skipButtonTarget([selector, hashBefore]: readonly [string, string]): string | null {
  const button = window.__clearA11y?.query(selector) ?? null;
  const active = document.activeElement;
  if (active && active !== button && active !== document.body && active.id) return active.id;
  if (location.hash === hashBefore) return null;
  const raw = location.hash.replace(/^#/, '');
  if (!raw) return null;
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // keep the raw fragment
  }
  return document.getElementById(id) ? id : null;
}

/** True when the element with id/name `id` exists. */
export function skipTargetExists(id: string): boolean {
  return !!(document.getElementById(id) || document.getElementsByName(id)[0]);
}

/** After activating a skip link and pressing Tab: did focus land inside or after the target? */
export function landedAfter(id: string): boolean | null {
  const target = document.getElementById(id) || document.getElementsByName(id)[0];
  const active = document.activeElement;
  if (!target || !active || active === document.body) return null;
  if (target === active || target.contains(active)) return true;
  return !!(target.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/**
 * True when a keyboard-focusable element exists inside or after the skip target in DOM order.
 * Without one, a Tab after the skip link has nowhere to go, so the check can't be verified.
 */
export function hasFocusableAfter(id: string): boolean {
  const target = document.getElementById(id) || document.getElementsByName(id)[0];
  if (!target) return false;
  const selector =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable="true"], [contenteditable=""], [tabindex]';
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).some((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false;
    const inOrAfter =
      el === target ||
      target.contains(el) ||
      !!(target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!inOrAfter) return false;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return (
      style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0
    );
  });
}

/** The page's rendered text (no hidden elements), capped so huge pages stay cheap to search. */
export function visibleText(): string {
  return (document.body?.innerText ?? '').slice(0, 20_000);
}

/** Resolves after two animation frames, so style changes from a key press are painted. */
export function nextFrames(): Promise<void> {
  return new Promise((resolve) => {
    // Background tabs may throttle rAF; never wait longer than 100 ms.
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
}

/**
 * The properties that can explain a backward jump from `from` to `to` (#196 item 5): a positive
 * `tabindex` on either stop, and on each stop and its containers below their nearest common
 * ancestor, CSS `order`, explicit grid placement, absolute positioning and floats, plus reversed
 * flex containers and dense grids that hold them. Facts only; `pickOrderCause` chooses.
 */
export function orderCauseFacts([from, to]: readonly [string, string]): OrderCauseHit[] {
  const h = window.__clearA11y;
  if (!h) return [];
  const a = h.query(from);
  const b = h.query(to);
  if (!a || !b) return [];
  const depth = 30; // most containers read on each side
  const parentOf = (el: Element): Element | null =>
    el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null);
  const above = new Set<Element>();
  for (let n: Element | null = a, i = 0; n && i <= depth; n = parentOf(n), i++) above.add(n);
  let common: Element | null = null;
  for (let n: Element | null = b, i = 0; n && i <= depth; n = parentOf(n), i++) {
    if (above.has(n)) {
      common = n;
      break;
    }
  }
  const hits: OrderCauseHit[] = [];
  const seen = new Set<string>();
  const add = (cause: OrderCauseHit['cause'], el: Element, property: string) => {
    const selector = h.deepSelector(el);
    const key = `${cause}|${selector}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push({ cause, selector, property, ...(el === a || el === b ? { onStop: true } : {}) });
  };
  for (const stop of [a, b]) {
    const raw = (stop.getAttribute('tabindex') ?? '').trim();
    if (/^\+?\d{1,6}$/.test(raw) && Number(raw) > 0)
      add('positive-tabindex', stop, `tabindex="${raw}"`);
    for (let n: Element | null = stop, i = 0; n && n !== common && i < depth; i++) {
      const parent = parentOf(n);
      const s = getComputedStyle(n);
      const ps = parent ? getComputedStyle(parent) : null;
      const flex = !!ps && ps.display.includes('flex');
      const grid = !!ps && ps.display.includes('grid');
      if ((flex || grid) && s.order !== '0') add('css-order', n, `order: ${s.order}`);
      if (grid) {
        const placed = (v: string) => v !== 'auto' && !v.startsWith('span');
        if (
          placed(s.gridRowStart) ||
          placed(s.gridColumnStart) ||
          placed(s.gridRowEnd) ||
          placed(s.gridColumnEnd)
        ) {
          add('grid-placement', n, `grid-area: ${s.gridArea}`);
        }
      }
      if (s.position === 'absolute') add('absolute-position', n, 'position: absolute');
      if (s.cssFloat !== 'none' && s.cssFloat !== '') add('float', n, `float: ${s.cssFloat}`);
      // The container that lays this box out, up to and including the common ancestor.
      if (parent && ps) {
        if (flex && ps.flexDirection.endsWith('-reverse')) {
          add('flex-reverse', parent, `flex-direction: ${ps.flexDirection}`);
        } else if (flex && ps.flexWrap === 'wrap-reverse') {
          add('flex-reverse', parent, 'flex-wrap: wrap-reverse');
        }
        if (grid && ps.gridAutoFlow.includes('dense')) {
          add('grid-placement', parent, `grid-auto-flow: ${ps.gridAutoFlow}`);
        }
      }
      n = parent;
    }
  }
  return hits;
}

/**
 * Facts for `classifyColumnRevisit` (#196): the two column boxes are the children of the nearest
 * element that holds both `prev` and `next` (a table row's cells, a grid's columns). Reports
 * whether `rowStop` sits in the same column as `prev`, and whether either column is a group of
 * its own (`fieldset`, list, `section`, a grouping role, or a box that holds a heading). Null when
 * a stop is gone.
 */
export function columnRevisitFacts([rowStop, prev, next]: readonly [string, string, string]): {
  sameColumn: boolean;
  grouped: boolean;
  column: string;
  otherColumn: string;
} | null {
  const h = window.__clearA11y;
  if (!h) return null;
  const k = h.query(rowStop);
  const a = h.query(prev);
  const b = h.query(next);
  if (!k || !a || !b) return null;
  const depth = 30;
  const parentOf = (el: Element): Element | null =>
    el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null);
  const above = new Set<Element>();
  for (let n: Element | null = a, i = 0; n && i <= depth; n = parentOf(n), i++) above.add(n);
  let common: Element | null = null;
  for (let n: Element | null = b, i = 0; n && i <= depth; n = parentOf(n), i++) {
    if (above.has(n)) {
      common = n;
      break;
    }
  }
  if (!common) return null;
  const columnOf = (el: Element): Element | null => {
    let n: Element | null = el;
    for (let i = 0; n && i <= depth; i++) {
      const p = parentOf(n);
      if (p === common) return n;
      n = p;
    }
    return null;
  };
  const colA = columnOf(a);
  const colB = columnOf(b);
  if (!colA || !colB || colA === a || colB === b) return null;
  const GROUP =
    'fieldset, li, ul, ol, dl, article, section, aside, nav, form, details, dialog, figure, table, [role=group], [role=region], [role=list], [role=listitem], [role=article], [role=tabpanel], [role=radiogroup], [role=dialog], [role=navigation], [role=grid], [role=row], [role=toolbar], [role=menu], [role=menubar], [role=tablist]';
  const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
  const grouped = (col: Element) => col.matches(GROUP) || !!col.querySelector(HEADING);
  return {
    sameColumn: colA.contains(k),
    grouped: grouped(colA) || grouped(colB),
    column: h.deepSelector(colA),
    otherColumn: h.deepSelector(colB),
  };
}

/** What the focused element says about arrow-key focus inside a composite widget (#192). */
export interface CompositeFacts {
  /** Lowercase tag of the focused element. */
  tag: string;
  /** Its explicit role (first token), or ''. */
  role: string;
  /** `type` of an `<input>`, or ''. */
  inputType: string;
  /** Role of the nearest composite container around it (tablist, menu, toolbar...), or ''. */
  containerRole: string;
  /** Selector of that container (the focused element itself for `aria-activedescendant`). */
  container: string;
  /** `aria-orientation` of the container, or ''. */
  orientation: string;
  rtl: boolean;
  /** The focused element has an `aria-activedescendant` attribute (even empty). */
  activeDescendant: boolean;
  /** `aria-controls` or `aria-owns` is set (a combobox that sets `aria-activedescendant` later). */
  controls: boolean;
  /** `aria-expanded` of the focused element, or null. */
  expanded: string | null;
}

/** Facts about the focused element for `compositeMove`, or null when nothing has focus. */
export function compositeFacts(): CompositeFacts | null {
  const h = window.__clearA11y;
  const el = h?.deepActive() ?? null;
  if (!el || !h) return null;
  const roleOf = (e: Element) => (e.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '';
  const container = el.parentElement?.closest(
    '[role=tablist], [role=menu], [role=menubar], [role=listbox], [role=tree], [role=treegrid], [role=grid], [role=radiogroup], [role=toolbar]',
  );
  const own = el.hasAttribute('aria-activedescendant') || roleOf(el) === 'combobox';
  const box = own ? el : (container ?? null);
  return {
    tag: el.tagName.toLowerCase(),
    role: roleOf(el),
    inputType: el.tagName === 'INPUT' ? (el as HTMLInputElement).type : '',
    containerRole: box ? roleOf(box) : '',
    container: box ? h.deepSelector(box) : '',
    orientation: box?.getAttribute('aria-orientation') ?? '',
    rtl: getComputedStyle(el).direction === 'rtl',
    activeDescendant: el.hasAttribute('aria-activedescendant'),
    controls: el.hasAttribute('aria-controls') || el.hasAttribute('aria-owns'),
    expanded: el.getAttribute('aria-expanded'),
  };
}

/** The element that should look focused, and where it is. */
export interface CompositeActive {
  selector: string;
  /** Its `aria-label` or text, trimmed, for the message. */
  name: string;
  /** Viewport coordinates. */
  client: Rect;
  /** `focus`: it has DOM focus. `activedescendant`: the focused element points at it. */
  via: 'focus' | 'activedescendant';
}

/**
 * The element that should look focused now: the element `aria-activedescendant` of the focused
 * element names, when it names one that exists, else the focused element. Null when nothing has
 * focus.
 */
export function compositeActive(): CompositeActive | null {
  const h = window.__clearA11y;
  const el = h?.deepActive() ?? null;
  if (!el || !h) return null;
  const id = el.getAttribute('aria-activedescendant');
  const root = el.getRootNode() as Document | ShadowRoot;
  const named = id ? root.getElementById(id) : null;
  const target = named ?? el;
  const r = target.getBoundingClientRect();
  const name = (target.getAttribute('aria-label') ?? target.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return {
    selector: h.deepSelector(target),
    name,
    client: { x: r.x, y: r.y, width: r.width, height: r.height },
    via: named ? 'activedescendant' : 'focus',
  };
}

/** Viewport rect of the element `selector` names, or null when it is gone. */
export function clientRectOf(selector: string): Rect | null {
  const el = window.__clearA11y?.query(selector) ?? null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/**
 * Where the element `selector` names is now: whether it has focus, the window's scroll position
 * and its viewport rect (null when it is gone). Compared before and after a masked focus crop on a
 * flow step (`samePlace`), so the crop shows the state that was measured.
 */
export function focusPlace(selector: string): {
  focused: boolean;
  scroll: { x: number; y: number };
  rect: Rect | null;
} {
  const h = window.__clearA11y;
  const active = h?.deepActive() ?? null;
  const el = h?.query(selector) ?? null;
  const r = el ? el.getBoundingClientRect() : null;
  return {
    focused: !!active && !!h && h.deepSelector(active) === selector,
    scroll: { x: window.scrollX, y: window.scrollY },
    rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
  };
}

/** `aria-expanded` of the focused element, or null. */
export function activeExpanded(): string | null {
  const el = window.__clearA11y?.deepActive() ?? null;
  return el ? el.getAttribute('aria-expanded') : null;
}
