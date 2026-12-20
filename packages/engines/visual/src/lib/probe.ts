import { ensureHelpers, installHelpers, type Page } from '@clear-a11y/browser';
import type { ClipMeasure } from './clipping.js';
import { installComposedTree } from './composed.js';
import type { Box, TextBox } from './geometry.js';
import type { FontMeasure } from './text-size.js';
import type { InlineSpacingMeasure } from '../rules/text-spacing-inline-important.js';
import type { LinkTextStyle } from '../rules/link-color-only.js';
import type { ContentItem } from '../rules/reflow-content-lost.js';
import type { FixedItem, FixedMeasure } from '../rules/reflow-fixed-cut-off.js';
import type { PinnedBar } from '../rules/reflow-sticky-bars.js';

export interface ReflowCulprit {
  id: number;
  selector: string;
  box: Box;
  tag: string;
  /** "exempt" = SC 1.4.10 two-dimensional exception (table, pre, code...); "media" = image-like. */
  kind: 'content' | 'exempt' | 'media';
}

export interface ReflowScroller {
  id: number;
  selector: string;
  box: Box;
  clientWidth: number;
  scrollWidth: number;
  /**
   * Is a data table, code, map, media or toolbar, or contains one that is itself wider than the
   * region (so it is what scrolls): covered by the SC exception.
   */
  exempt: boolean;
  /** Buttons next to the region (up to 6), with their names: possible previous/next controls. */
  buttons: { id: number; name: string }[];
}

export interface ReflowMeasure {
  viewportWidth: number;
  scrollWidth: number;
  culprits: ReflowCulprit[];
  scrollers: ReflowScroller[];
}

export interface TargetInfo {
  id: number;
  selector: string;
  box: Box;
  /** Ids of targets that contain this one. */
  ancestors: number[];
  exempt?: 'inline' | 'user-agent';
  /** Matches a configured "equivalent control elsewhere" selector. */
  equivalent: boolean;
  /**
   * False for a plain link, button or summary (text only) whose box is exactly what the browser
   * draws for its text with no author styles, measured on a style-free copy in a shadow root.
   */
  authorSized: boolean;
  /** Absolute address of a link, unless it is a bare fragment or a `javascript:`, `data:` or `vbscript:` URL. */
  href?: string;
  /** Explicit or implied role, and a simple accessible name (for finding equivalent controls). */
  role?: string;
  name?: string;
  /**
   * Set when the target is the `<label>` of a visually hidden checkbox or radio (a custom
   * control drawn by its label): the hidden input's selector.
   */
  control?: string;
  html: string;
}

export interface ContrastCandidate {
  id: number;
  selector: string;
  clip: Box;
  color: string;
  opacity: number;
  fontSize: number;
  fontWeight: number;
  /**
   * Why axe-core can't settle the contrast: `background-image` (image or gradient behind the
   * text), `overlap` (other painted content between the text and its background, or the text's
   * box drawn over other content, like a tooltip), `obscured` (another element covers part of the
   * text).
   */
  reason: 'background-image' | 'overlap' | 'obscured' | 'solid';
  text: string;
  /**
   * Set when the element's own text is only symbols (an arrow, a check mark): axe-core leaves
   * those open ("only non-text characters") on any background, so they are measured even on a
   * solid one (`reason: 'solid'`), against SC 1.4.11's 3:1. `alone`: the symbol is the only
   * visible content of its link, button, cell, list item or parent.
   */
  symbols?: { alone: boolean };
}

/** The text-contrast candidates of a page view, and what the probe could not hand over. */
export interface ContrastCandidates {
  candidates: ContrastCandidate[];
  /** More candidates were left after `max` (ADR 0026 `cap`). */
  truncated: boolean;
  /**
   * Visible text the two-shot measurement can't handle yet: gradient text (`background-clip:
   * text`) and a transparent text fill. Counted so the page view is marked incomplete.
   */
  unmeasured: number;
}

export interface NonTextCandidate {
  id: number;
  selector: string;
  box: Box;
  borders: { top: number; right: number; bottom: number; left: number };
  /** Computed border colors, per side: a side that is off screen is judged by a matching one. */
  borderColors: { top: string; right: string; bottom: string; left: string };
  /** Has a box shadow, which can draw a cue on one side only. */
  shadow: boolean;
  kind: 'input' | 'icon-button';
}

/** A link inside a block of text, with its style and the style of the text around it (SC 1.4.1). */
export interface LinkCandidate {
  id: number;
  selector: string;
  /** The link's text, shortened. */
  name: string;
  /**
   * Shares a line with text that is not a link and is longer than the link's own text: it sits
   * inside a sentence.
   */
  inSentence: boolean;
  link: LinkTextStyle;
  /** The block's own text style. */
  block: LinkTextStyle;
  /** The style most of the text around the link has (by characters). */
  text: LinkTextStyle;
  /** That text is the block's own (or another box), not an inline element inside it. */
  textIsBlock: boolean;
  /** Holds an image or an icon drawn with ::before or ::after. */
  icon: boolean;
}

export interface HoverTrigger {
  id: number;
  selector: string;
  source: 'css' | 'describedby' | 'data-attr';
}

export interface NewContent {
  id: number;
  selector: string;
  box: Box;
  /** Out of flow (absolute/fixed) and drawn over other text or controls. */
  obscures: boolean;
  /** Communicates an input error (role=alert): exempt from the dismissible requirement. */
  isError: boolean;
}

/** In-page API installed as `window.__ca11yVisual`. */
export interface VisualProbe {
  /**
   * Elements that clip their content (`overflow: hidden | clip`) and hold visible text, with how
   * much they hide. Walks open shadow roots and same-origin frames (`__ca11yComposed`).
   */
  clipping(): ClipMeasure[];
  /**
   * Ids of every element that has visible text of its own, plus all their composed ancestors:
   * the elements on screen with text in them. Taken at a baseline so `newlyClipped` can tell an
   * element that only starts clipping after a change from one the change created.
   */
  renderedTextIds(): number[];
  /**
   * Computed font sizes of up to `max` rendered elements with visible text of their own, and of
   * text-based form controls (text inputs, selects, text areas, buttons), in composed tree order.
   */
  fontSizes(max: number): FontMeasure[];
  /**
   * The browser's default text sizes in px: `standard` (`font-size: medium`), `fixed` (medium
   * monospace) and `control` (its own form-control font, `-webkit-small-control` in Chromium;
   * NaN when the browser doesn't know that keyword).
   */
  defaultFontSizes(): { standard: number; fixed: number; control: number };
  /**
   * Line boxes of text elements and controls, in page coordinates, for the overlap checks. Walks
   * open shadow roots and same-origin frames (`__ca11yComposed`); text in a frame is placed in the
   * top page and cut to where the frame shows it.
   */
  textBoxes(maxText: number, maxControls: number): TextBox[];
  /**
   * Up to `max` spacing properties (letter-spacing, word-spacing, line-height) that a style
   * attribute declares with `!important` on an element with visible text of its own, with the used
   * value, the font size and how many lines the element's own text takes (SC 1.4.12; W3C ACT
   * 24afc2, 9e45ec, 78fd32). Walks open shadow roots and same-origin frames.
   */
  inlineSpacing(max: number): InlineSpacingMeasure[];
  /** The element with this probe id (for CDP lookups), or undefined when it is gone. */
  element(id: number): Element | undefined;
  reflow(): ReflowMeasure;
  /** Links, buttons and form controls shown now (SC 1.4.10, F102), top document and shadow roots. */
  contentItems(max: number): ContentItem[];
  /** Clicks the element (`HTMLElement.click()`); false when it is gone. */
  click(id: number): boolean;
  /** Whether a toggle shows its content now: `aria-expanded`, an open popover or `<details>`. */
  toggleOpen(id: number): boolean | undefined;
  /** Horizontal scroll position of an element. */
  scrollLeftOf(id: number): number | undefined;
  setScrollLeft(id: number, left: number): void;
  /** Fixed-position elements with their text and controls, in viewport coordinates. */
  fixedElements(max: number): FixedMeasure[];
  /** Outermost fixed and sticky elements in the viewport, in viewport coordinates. */
  pinnedBars(): PinnedBar[];
  targets(equivalentSelectors: string[]): TargetInfo[];
  /**
   * Scrolls the target into view and tests points `step` px apart, up to `reach` px around its
   * box, with `document.elementFromPoint`. Each sample is `[dx, dy, hit]`, relative to the
   * element's top-left corner; `hit` is 1 when the point lands on the target, a descendant, or
   * (checkbox, radio) a label of it or the control a label is for. Undefined when it is gone.
   */
  hitSamples(id: number, reach: number, step: number): [number, number, number][] | undefined;
  /**
   * Draws (box) or removes (undefined) a 24px circle centered on a page box, for the screenshot
   * of a target-size finding. It takes no clicks and is removed right after the screenshot.
   */
  targetCircle(box: Box | undefined, diameter: number): void;
  /**
   * Up to `max` text elements whose background is not one solid color, then, in the slots left,
   * elements whose own text is only symbols. Walks open shadow roots and same-origin frames.
   */
  contrastCandidates(max: number): ContrastCandidates;
  nonTextCandidates(max: number): NonTextCandidate[];
  hoverTriggers(max: number): HoverTrigger[];
  /** Links inside text, up to `max`, with their resting style and that of the text around them. */
  linkCandidates(max: number): LinkCandidate[];
  /**
   * A link's style as it is now, measured like `linkCandidates` does, and whether it is under the
   * pointer or has focus.
   */
  linkStyle(id: number): { style: LinkTextStyle; hovered: boolean; focused: boolean } | undefined;
  /**
   * Scrolls the link into view and returns the center of its first line box, in viewport
   * coordinates. Undefined when it is gone or something else is on top of it there.
   */
  linkPoint(id: number): { x: number; y: number } | undefined;
  /** Scrolls the element into view and returns its viewport box. */
  viewportBox(id: number): Box | undefined;
  /**
   * Scrolls the element into view and returns the box around its own text, in viewport
   * coordinates (the top viewport, for text in a frame). Undefined when it is gone or has no
   * rendered text.
   */
  textViewportBox(id: number): Box | undefined;
  /**
   * For an element in a same-origin frame: the part of the top viewport where that frame shows
   * its content. Undefined for an element of the top document.
   */
  frameBounds(id: number): Box | undefined;
  /** The viewport's size without scrollbars, in CSS pixels. */
  viewportSize(): { width: number; height: number };
  /**
   * Scrolls the control into view and returns its viewport box and the part of the viewport where
   * its surroundings can be seen: the viewport, cut by every ancestor that clips its overflow (a
   * dialog or list that scrolls), up to the top layer or a fixed ancestor. Undefined when gone.
   */
  controlView(id: number): { box: Box; bounds: Box } | undefined;
  focus(id: number): void;
  blur(): void;
  /** Blurs the element when it has focus (or holds the focused element). True when it did. */
  blurIfFocused(id: number): boolean;
  /**
   * Remembers the scroll position of the window and of every element that can scroll, so
   * `restoreScroll` can put them back after checks that scroll controls and text into view.
   */
  saveScroll(): void;
  /** Puts back what `saveScroll` remembered, at once (whatever `scroll-behavior` says). */
  restoreScroll(): void;
  setHidden(id: number, hidden: boolean): void;
  scaleFonts(factor: number): void;
  restoreFonts(): void;
  /**
   * Applies (true) or removes (false) the WCAG 1.4.12 text spacing: the W3C bookmarklet's style in
   * the document, in every open shadow root and in every same-origin frame, and on elements whose
   * style attribute sets one of the properties with `!important` (which beats any style sheet), the
   * same values as `!important` inline styles. Removing it puts back each changed style attribute
   * exactly as it was.
   */
  setTextSpacing(on: boolean): void;
  snapshotVisible(): void;
  newlyVisible(): NewContent[];
  visibleIds(ids: number[]): boolean[];
}

declare global {
  interface Window {
    /** Installed by `ensureProbe(page)` before any engine code calls it. */
    __ca11yVisual: VisualProbe;
  }
}

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Requires `window.__clearA11y` (ensureHelpers) for selectors and visibility, and
 * `window.__ca11yComposed` (installComposedTree) to reach shadow roots and frames.
 */
export function installVisualProbe(): void {
  if (Object.prototype.hasOwnProperty.call(window, '__ca11yVisual')) return;
  // ensureProbe() installs the shared helpers and the composed tree first.
  const H = window.__clearA11y as NonNullable<Window['__clearA11y']>;
  const C = window.__ca11yComposed;
  const ids = new WeakMap<Element, number>();
  const byId = new Map<number, Element>();
  let next = 1;
  const idOf = (el: Element): number => {
    let id = ids.get(el);
    if (id === undefined) {
      id = next++;
      ids.set(el, id);
      byId.set(id, el);
    }
    return id;
  };
  const pageBox = (r: DOMRect | DOMRectReadOnly): Box => ({
    x: r.x + window.scrollX,
    y: r.y + window.scrollY,
    width: r.width,
    height: r.height,
  });
  const all = (): Element[] => Array.from(document.body.querySelectorAll('*'));
  const SKIP_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'TITLE']);
  const INTERACTIVE =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [onclick], ' +
    '[role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], ' +
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="switch"], [role="option"]';

  /** Hidden for sighted users even though it may have a box: opacity 0 or visually-hidden clipping. */
  const renderCache = new Map<Element, boolean>();
  /**
   * The open modal, if any. Content outside it is inert and sits behind the backdrop, so it is
   * not what a sighted user is looking at in this state and must not be measured.
   */
  const openModal = (): Element | null => {
    const native = document.querySelector('dialog:modal');
    if (native) return native;
    return (
      Array.from(document.querySelectorAll('[aria-modal="true"]')).find((m) => {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      }) ?? null
    );
  };
  // Composed (C.*) so content in shadow roots and frames is judged by its hosts and frames too.
  const isRendered = (el: Element | null): boolean => {
    if (el && C.closest(el, '[inert]')) return false;
    const modal = el ? openModal() : null;
    if (el && modal && !C.contains(modal, el) && !C.contains(el, modal)) return false;
    return isRenderedInPage(el);
  };
  /**
   * True when `parent` doesn't render `child`: a closed `<details>` renders only its summary
   * (Chrome lays the rest out under `content-visibility: hidden`, so boxes can look real), and
   * `content-visibility: hidden` (also `hidden="until-found"`) skips an element's contents.
   */
  const contentsSkipped = (parent: Element | null, child: Element): boolean => {
    if (!parent) return false;
    // Not `instanceof`: an element in a frame belongs to the frame's realm.
    if (parent.localName === 'details' && !(parent as HTMLDetailsElement).open)
      return parent.querySelector(':scope > summary') !== child;
    return C.style(parent).contentVisibility === 'hidden';
  };
  const isRenderedInPage = (el: Element | null): boolean => {
    if (!el || el === document.documentElement) return true;
    const cached = renderCache.get(el);
    if (cached !== undefined) return cached;
    const cs = C.style(el);
    let ok = true;
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) ok = false;
    else if (
      cs.overflow !== 'visible' &&
      (el as HTMLElement).clientWidth <= 2 &&
      (el as HTMLElement).clientHeight <= 2
    )
      ok = false;
    else if (cs.clip && cs.clip !== 'auto' && /rect\(\s*0/.test(cs.clip)) ok = false;
    else if (/inset\(\s*50%/.test(cs.clipPath)) ok = false;
    else if (contentsSkipped(C.parent(el), el)) ok = false;
    else ok = isRenderedInPage(C.parent(el));
    renderCache.set(el, ok);
    return ok;
  };

  const ownText = (el: Element): Text[] =>
    Array.from(el.childNodes).filter(
      (n): n is Text => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
    );

  /** True when the viewport point lies on one of the element's own text line boxes. */
  const ownTextAt = (el: Element, x: number, y: number): boolean =>
    ownText(el).some((t) => {
      const range = document.createRange();
      range.selectNodeContents(t);
      return Array.from(range.getClientRects()).some(
        (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      );
    });

  const hasVisibleText = (el: Element): boolean => {
    // The element's own document: it may be in a frame.
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || SKIP_TEXT.has(parent.tagName)) continue;
      if ((n.textContent ?? '').trim() && H.isVisible(parent)) return true;
    }
    return false;
  };

  const clips = (v: string) => v === 'hidden' || v === 'clip';
  /** Contains a running animation that lasts more than five seconds (or forever). */
  const scrollsForever = (el: Element): boolean =>
    el.getAnimations({ subtree: true }).some((a) => {
      if (a.playState !== 'running') return false;
      const d = a.effect?.getComputedTiming().activeDuration;
      return typeof d === 'number' && (!Number.isFinite(d) || d > 5000);
    });

  /** An HTML element, from any frame (`instanceof HTMLElement` is false across realms). */
  const isHtml = (el: Element): el is HTMLElement =>
    el.namespaceURI === 'http://www.w3.org/1999/xhtml';

  const clipping = (): ClipMeasure[] => {
    renderCache.clear();
    const out: ClipMeasure[] = [];
    // Composed (#198): boxes in open shadow roots and same-origin frames clip text too.
    for (const el of C.elements()) {
      if (!isHtml(el)) continue;
      if (el.matches('input, select, textarea, iframe, frame, video, canvas, img')) continue;
      if (el.closest('svg')) continue;
      const cs = C.style(el);
      const cx = clips(cs.overflowX);
      const cy = clips(cs.overflowY);
      if (!cx && !cy) continue;
      if (el.clientWidth <= 2 || el.clientHeight <= 2) continue;
      if (!isRendered(el) || !H.isVisible(el) || !hasVisibleText(el)) continue;
      // A marquee or ticker clips its moving content by design, and the content's position
      // changes between measurements; visual/motion-without-pause (2.2.2) reports it instead.
      // Chromium animates <marquee> internally, out of reach of getAnimations(), so it is named.
      if (el.localName === 'marquee' || C.closest(el, 'marquee') || scrollsForever(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      out.push({
        id: idOf(el),
        selector,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        scrollWidth: cx ? el.scrollWidth : el.clientWidth,
        scrollHeight: cy ? el.scrollHeight : el.clientHeight,
        ellipsis: cs.textOverflow === 'ellipsis',
        nowrap: cs.whiteSpace === 'nowrap' || cs.getPropertyValue('text-wrap-mode') === 'nowrap',
        ...(Number.isFinite(parseFloat(cs.lineHeight))
          ? { lineHeight: parseFloat(cs.lineHeight) }
          : {}),
        boxHeight: el.getBoundingClientRect().height,
      });
    }
    return out;
  };

  /** Has visible text of its own (not only in descendants). */
  const hasOwnVisibleText = (el: Element): boolean =>
    !SKIP_TEXT.has(el.tagName) && ownText(el).length > 0 && H.isVisible(el);

  const renderedTextIds = (): number[] => {
    renderCache.clear();
    const seen = new Set<number>();
    for (const el of C.elements()) {
      if (!hasOwnVisibleText(el) || !isRendered(el)) continue;
      // Stop at the first ancestor already added: its own ancestors are in the set too.
      for (let n: Element | null = el; n; n = C.parent(n)) {
        const id = idOf(n);
        if (seen.has(id)) break;
        seen.add(id);
      }
    }
    return [...seen];
  };

  /** Form controls whose text people type or read: not checkboxes, radios, sliders or pickers. */
  const TEXT_CONTROL =
    'textarea, select, button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])' +
    ':not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"])';

  const fontSizes = (max: number): FontMeasure[] => {
    renderCache.clear();
    const out: FontMeasure[] = [];
    const measured = new Map<Element, number>();
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (!isHtml(el) || el.closest('svg')) continue;
      const control = el.matches(TEXT_CONTROL);
      if (control ? !H.isVisible(el) : !hasOwnVisibleText(el)) continue;
      if (!isRendered(el)) continue;
      const fontSize = parseFloat(C.style(el).fontSize);
      if (!(fontSize > 0)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      let parent: number | undefined;
      for (let n = C.parent(el); n && parent === undefined; n = C.parent(n))
        parent = measured.get(n);
      const id = idOf(el);
      measured.set(el, id);
      out.push({
        id,
        selector,
        fontSize,
        ...(control ? { control: true as const } : {}),
        ...(parent !== undefined ? { parent } : {}),
      });
    }
    return out;
  };

  const defaultFontSizes = (): { standard: number; fixed: number; control: number } => {
    /** NaN when the browser drops the declaration (then the div would only inherit a size). */
    const read = (css: string): number => {
      const d = document.createElement('div');
      d.style.cssText = css;
      if (!d.style.fontSize && !d.style.font) return NaN;
      d.style.position = 'absolute';
      d.style.visibility = 'hidden';
      d.textContent = 'x';
      document.documentElement.appendChild(d);
      const size = parseFloat(getComputedStyle(d).fontSize);
      d.remove();
      return size;
    };
    return {
      standard: read('font-family:serif;font-size:medium'),
      fixed: read('font-family:monospace;font-size:medium'),
      control: read('font:-webkit-small-control'),
    };
  };

  const intersect = (a: Box, b: Box): Box | undefined => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.width, b.x + b.width) - x;
    const h = Math.min(a.y + a.height, b.y + b.height) - y;
    return w > 0 && h > 0 ? { x, y, width: w, height: h } : undefined;
  };
  /**
   * A box from the element's own viewport (`getBoundingClientRect`, ranges) in top-page
   * coordinates: moved by its frames' offset and cut to where its frame shows it. Undefined when
   * the frame doesn't show that part.
   */
  const topPageBox = (el: Element, r: DOMRect | DOMRectReadOnly): Box | undefined => {
    const f = C.frame(el);
    const b: Box = { x: r.x + f.x, y: r.y + f.y, width: r.width, height: r.height };
    const shown = f.bounds ? intersect(b, f.bounds) : b;
    return shown && { ...shown, x: shown.x + window.scrollX, y: shown.y + window.scrollY };
  };
  /** The top document's `<html>` and `<body>`: where composed walks up the page stop. */
  const isTopRoot = (el: Element) => el === document.body || el === document.documentElement;
  /** A frame's own `<html>` or `<body>`: passed over (the frame's bounds already cut its content). */
  const isFrameRoot = (el: Element) => el.localName === 'html' || el.localName === 'body';

  /**
   * Nearest composed ancestor (or self) that clips or scrolls its content, excluding the viewport,
   * in page coordinates.
   */
  const clipBoxOf = (el: Element): Box | undefined => {
    for (let n: Element | null = el; n && !isTopRoot(n); n = C.parent(n)) {
      if (isFrameRoot(n)) continue;
      const cs = C.style(n);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')
        return topPageBox(n, n.getBoundingClientRect()) ?? { x: 0, y: 0, width: 0, height: 0 };
    }
    return undefined;
  };
  const fixedCache = new Map<Element, boolean>();
  const inFixed = (el: Element | null): boolean => {
    if (!el || isTopRoot(el)) return false;
    const c = fixedCache.get(el);
    if (c !== undefined) return c;
    const p = C.style(el).position;
    const v = p === 'fixed' || p === 'sticky' || inFixed(C.parent(el));
    fixedCache.set(el, v);
    return v;
  };
  const ancestorIds = (el: Element): number[] => {
    const out: number[] = [];
    for (let n = C.parent(el); n && !isTopRoot(n); n = C.parent(n)) out.push(idOf(n));
    return out;
  };
  /** Boxes of the element's own visible text nodes' line fragments, in page coordinates. */
  const ownTextRects = (el: Element, texts: Text[], clip: Box | undefined): Box[] => {
    const rects: Box[] = [];
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 1 || r.height < 1) continue;
        const b = topPageBox(el, r);
        const c = b && clip ? intersect(b, clip) : b;
        if (c) rects.push(c);
      }
    }
    return rects;
  };

  const POPUP_ROLES =
    '[role="listbox"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="tooltip"], ' +
    '[role="tree"], [role="grid"]';
  /** True when a control with `aria-expanded="true"` opens this element (`aria-controls`). */
  const openedByControl = (el: Element): boolean => {
    if (!el.id) return false;
    try {
      const sel = `[aria-expanded="true"][aria-controls~="${CSS.escape(el.id)}"]`;
      return !!C.root(el).querySelector(sel);
    } catch {
      return false;
    }
  };
  /**
   * The open popup an element is drawn in, or undefined for page content: the nearest absolutely
   * or fixed positioned ancestor (or the element) that is a listbox, menu, dialog, tooltip, tree
   * or grid, an open popover, or what an expanded control opens. A popup laid over the page is
   * meant to cover it, so the overlap checks don't compare the two.
   */
  const popupLayer = (el: Element): number | undefined => {
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const position = C.style(n).position;
      if (position !== 'absolute' && position !== 'fixed') continue;
      if (n.matches(POPUP_ROLES) || popoverOpen(n) === true || openedByControl(n)) return idOf(n);
    }
    return undefined;
  };
  const withLayer = (box: TextBox, el: Element): TextBox => {
    const layer = popupLayer(el);
    return layer === undefined ? box : { ...box, layer };
  };

  const textBoxes = (maxText: number, maxControls: number): TextBox[] => {
    renderCache.clear();
    fixedCache.clear();
    const out: TextBox[] = [];
    // Composed (#212): text in open shadow roots and same-origin frames is laid out too. Text
    // directly in <body> first, as a tree walk would find it.
    const composed = C.elements();
    let count = 0;
    for (const el of [document.body, ...composed]) {
      if (count >= maxText) break;
      if (SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      const texts = ownText(el);
      if (!texts.length) continue;
      if (!isRendered(el) || inFixed(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const rects = ownTextRects(el, texts, clipBoxOf(el));
      if (!rects.length) continue;
      count++;
      out.push(
        withLayer({ id: idOf(el), selector, kind: 'text', rects, ancestors: ancestorIds(el) }, el),
      );
    }
    let controls = 0;
    for (const el of composed) {
      if (controls >= maxControls) break;
      if (!el.matches(INTERACTIVE)) continue;
      if (!isRendered(el) || inFixed(el) || !H.isVisible(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const clip = clipBoxOf(C.parent(el) ?? el);
      // One box per line fragment: an inline link that wraps onto a second line has a bounding box
      // spanning both lines' full width, which would "overlap" the text beside it on each line.
      const rects = Array.from(el.getClientRects())
        .filter((r) => r.width >= 1 && r.height >= 1)
        .map((r) => {
          const b = topPageBox(el, r);
          return b && clip ? intersect(b, clip) : b;
        })
        .filter((c): c is Box => !!c);
      if (!rects.length) continue;
      controls++;
      out.push(
        withLayer(
          { id: idOf(el), selector, kind: 'control', rects, ancestors: ancestorIds(el) },
          el,
        ),
      );
    }
    return out;
  };

  const SPACING_PROPS = ['letter-spacing', 'word-spacing', 'line-height'] as const;
  /** Tops of the element's own text lines, in its viewport, sorted, one per line. */
  const lineTops = (el: Element, texts: Text[]): number[] => {
    const tops: number[] = [];
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects()))
        if (r.width >= 1 && r.height >= 1) tops.push(r.top);
    }
    tops.sort((a, b) => a - b);
    // Fragments of one line share their top (to within a pixel or two).
    return tops.filter((t, i) => i === 0 || t - (tops[i - 1] as number) > 2);
  };
  const inlineSpacing = (max: number): InlineSpacingMeasure[] => {
    renderCache.clear();
    const out: InlineSpacingMeasure[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (!isHtml(el) || !el.hasAttribute('style')) continue;
      const inline = el.style;
      const props = SPACING_PROPS.filter((p) => inline.getPropertyPriority(p) === 'important');
      if (!props.length || !hasOwnVisibleText(el) || !isRendered(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const cs = C.style(el);
      const fontSize = parseFloat(cs.fontSize);
      if (!(fontSize > 0)) continue;
      const tops = lineTops(el, ownText(el));
      for (const property of props) {
        const value = cs.getPropertyValue(property);
        let used: number;
        if (property !== 'line-height') used = value === 'normal' ? 0 : parseFloat(value);
        else if (value !== 'normal') used = parseFloat(value);
        else {
          // `normal` has no computed length: the distance between lines is the used value.
          const gaps = tops.slice(1).map((t, i) => t - (tops[i] as number));
          used = gaps.length ? Math.min(...gaps) : NaN;
        }
        if (!Number.isFinite(used)) continue;
        out.push({
          id: idOf(el),
          selector,
          property,
          declared: inline.getPropertyValue(property),
          fontSize,
          used,
          lines: tops.length,
        });
      }
    }
    return out;
  };
  const element = (id: number): Element | undefined => byId.get(id);

  const EXEMPT_2D =
    'table, pre, code, [role="grid"], [role="table"], [role="treegrid"], [role="toolbar"], [role="application"], math';
  const MEDIA = 'img, svg, canvas, video, iframe, object, embed, map, picture, [role="img"]';

  const reflow = (): ReflowMeasure => {
    renderCache.clear();
    const de = document.documentElement;
    const vw = de.clientWidth;
    const scrollWidth = Math.max(de.scrollWidth, document.body.scrollWidth);
    const culprits: ReflowCulprit[] = [];
    const scrollers: ReflowScroller[] = [];
    /** Composed parent below body: a shadow root's host counts as its parent. */
    const up = (el: Element): Element | null => {
      const p = C.parent(el);
      return p && p !== document.body && p !== de ? p : null;
    };
    const containedCache = new Map<Element, boolean>();
    /** True when an ancestor below body contains horizontal overflow (scrolls or clips). */
    const contained = (el: Element | null): boolean => {
      if (!el) return false;
      const c = containedCache.get(el);
      if (c !== undefined) return c;
      const v = C.style(el).overflowX !== 'visible' || contained(up(el));
      containedCache.set(el, v);
      return v;
    };
    const overflowsRight = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right + window.scrollX > vw + 1;
    };
    /**
     * The region is exempt content itself, or exempt content inside it is wider than the region
     * (#197): a small table or an icon in a row of cards doesn't make the cards two-dimensional.
     */
    const exemptScroller = (el: HTMLElement): boolean => {
      if (el.matches(`${EXEMPT_2D}, ${MEDIA}`)) return true;
      const limit = el.clientWidth + 1;
      return Array.from(el.querySelectorAll(`${EXEMPT_2D}, ${MEDIA}`)).some(
        (d) => Math.max(d.getBoundingClientRect().width, d.scrollWidth) > limit,
      );
    };
    // Composed (#197): the top document and open shadow roots, so a wide element inside a web
    // component is named instead of its host (or missed when the host fits). Frames scroll their
    // own content and are left out.
    for (const el of C.elements()) {
      if (el.ownerDocument !== document) continue;
      const cs = C.style(el);
      if (
        isHtml(el) &&
        (cs.overflowX === 'auto' || cs.overflowX === 'scroll') &&
        el.scrollWidth > el.clientWidth + 1 &&
        el.clientWidth > 2 &&
        isRendered(el) &&
        !el.matches('textarea, select')
      ) {
        const selector = C.selector(el);
        if (selector)
          scrollers.push({
            id: idOf(el),
            selector,
            box: pageBox(el.getBoundingClientRect()),
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            exempt: exemptScroller(el),
            buttons: nearbyButtons(el, up),
          });
      }
      if (cs.position === 'fixed' || !H.isVisible(el) || !isRendered(el)) continue;
      if (!overflowsRight(el) || contained(up(el))) continue;
      const parent = up(el);
      if (parent && overflowsRight(parent)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const kind = C.closest(el, EXEMPT_2D) ? 'exempt' : C.closest(el, MEDIA) ? 'media' : 'content';
      culprits.push({
        id: idOf(el),
        selector,
        box: pageBox(el.getBoundingClientRect()),
        tag: el.tagName.toLowerCase(),
        kind,
      });
    }
    return { viewportWidth: vw, scrollWidth, culprits, scrollers };
  };

  const BUTTONS = 'button, [role="button"]';
  const MAX_CAROUSEL_BUTTONS = 6;
  /** A button's name for matching "previous" and "next": aria-label, text or title. */
  const buttonName = (b: Element): string =>
    [b.getAttribute('aria-label'), b.textContent, b.getAttribute('title')]
      .map((v) => (v ?? '').replace(/\s+/g, ' ').trim())
      .find(Boolean)
      ?.slice(0, 80) ?? '';
  /**
   * Buttons that may move a scrolling region: those whose `aria-controls` names it, else the
   * buttons in its nearest ancestor (up to three levels) that has any.
   */
  const nearbyButtons = (
    el: Element,
    up: (el: Element) => Element | null,
  ): { id: number; name: string }[] => {
    const found = new Map<Element, string>();
    const add = (b: Element) => {
      if (found.size >= MAX_CAROUSEL_BUTTONS || found.has(b)) return;
      if (isRendered(b) && H.isVisible(b)) found.set(b, buttonName(b));
    };
    if (el.id)
      for (const b of Array.from(C.root(el).querySelectorAll(`[aria-controls]`)))
        if (
          b.matches(BUTTONS) &&
          (b.getAttribute('aria-controls') ?? '').split(' ').includes(el.id)
        )
          add(b);
    let n: Element | null = el;
    for (let i = 0; i < 3 && found.size === 0; i++) {
      n = n ? up(n) : null;
      if (!n) break;
      for (const b of Array.from(n.querySelectorAll(BUTTONS))) add(b);
    }
    return [...found].map(([b, name]) => ({ id: idOf(b), name }));
  };

  /** Links, buttons and form controls compared between the wide and the 320 px layout (F102). */
  const CONTENT_ITEMS =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], ' +
    '[role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], ' +
    '[role="switch"], [role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const FORM_CONTROL =
    'input, select, textarea, [role="checkbox"], [role="radio"], [role="switch"], ' +
    '[role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const REGION =
    'nav, header, footer, aside, form, main, dialog, [role="navigation"], [role="banner"], ' +
    '[role="contentinfo"], [role="complementary"], [role="search"], [role="dialog"], ' +
    '[role="main"], [role="region"]';
  const squash = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();
  /** A label's text without the text of the control inside it (a select's options). */
  const labelText = (label: Element): string => {
    const copy = label.cloneNode(true) as Element;
    for (const c of Array.from(copy.querySelectorAll('select, textarea, input, option')))
      c.remove();
    return squash(copy.textContent);
  };
  /** A short accessible name: aria-label, aria-labelledby, labels, text, alt, value, title. */
  const itemName = (el: Element): string => {
    const aria = squash(el.getAttribute('aria-label'));
    if (aria) return aria;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const root = C.root(el);
      const text = squash(
        by
          .split(' ')
          .filter(Boolean)
          .map((id) => root.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (text) return text;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels?.length) {
      const text = squash(Array.from(labels).map(labelText).join(' '));
      if (text) return text;
    }
    if (!el.matches('select, textarea, input')) {
      const text = squash(el.textContent);
      if (text) return text;
      const alt = squash(el.querySelector('img[alt]')?.getAttribute('alt'));
      if (alt) return alt;
    } else if (el.matches('input[type="submit"], input[type="button"], input[type="reset"]')) {
      const value = squash((el as HTMLInputElement).value);
      if (value) return value;
    }
    return squash(el.getAttribute('title')) || squash(el.getAttribute('placeholder'));
  };
  const isToggle = (el: Element): boolean => {
    if (el.matches('[aria-expanded="false"], [popovertarget], [commandfor]')) return true;
    const details = el.parentElement;
    return (
      el.localName === 'summary' &&
      details?.localName === 'details' &&
      !(details as HTMLDetailsElement).open
    );
  };
  const contentItems = (max: number): ContentItem[] => {
    renderCache.clear();
    const out: ContentItem[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !isHtml(el) || !el.matches(CONTENT_ITEMS)) continue;
      if (C.closest(el, '[aria-hidden="true"]')) continue;
      if (!isRendered(el) || !H.isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      // Moved off the page (a skip link at left: -9999px) or a 1px visually hidden box.
      if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) continue;
      if (r.width <= 2 && r.height <= 2) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const full = itemName(el);
      // The resolved URL; the engine keeps only real destinations (linkTarget, #197).
      const raw = el.localName === 'a' ? el.getAttribute('href') : null;
      const href = raw && raw.trim() !== '#' ? (el as HTMLAnchorElement).href : undefined;
      const parent = C.parent(el);
      const region = parent ? C.closest(parent, REGION) : null;
      out.push({
        id: idOf(el),
        selector,
        kind: el.matches(FORM_CONTROL)
          ? 'control'
          : el.matches('a[href], [role="link"]')
            ? 'link'
            : 'button',
        name: full.slice(0, 200).toLowerCase(),
        label: full.slice(0, 80),
        ...(href ? { href } : {}),
        ...(C.closest(el, 'nav, [role="navigation"]') ? { nav: true as const } : {}),
        ...(isToggle(el) ? { toggle: true as const } : {}),
        region: (region && C.selector(region)) || 'body',
      });
    }
    return out;
  };

  const click = (id: number): boolean => {
    const el = byId.get(id) as HTMLElement | undefined;
    if (!el || !el.isConnected || typeof el.click !== 'function') return false;
    el.click();
    return true;
  };
  const popoverOpen = (el: Element | null | undefined): boolean | undefined => {
    if (!el) return undefined;
    try {
      return el.matches(':popover-open') || (el.localName === 'dialog' && el.hasAttribute('open'));
    } catch {
      return undefined;
    }
  };
  const toggleOpen = (id: number): boolean | undefined => {
    const el = byId.get(id);
    if (!el) return undefined;
    if (el.localName === 'summary' && el.parentElement?.localName === 'details')
      return (el.parentElement as HTMLDetailsElement).open;
    const target = el.getAttribute('popovertarget') ?? el.getAttribute('commandfor');
    if (target) return popoverOpen(C.root(el).getElementById(target));
    const expanded = el.getAttribute('aria-expanded');
    return expanded === null ? undefined : expanded === 'true';
  };
  const scrollLeftOf = (id: number): number | undefined => {
    const el = byId.get(id);
    return el ? el.scrollLeft : undefined;
  };
  const setScrollLeft = (id: number, left: number) =>
    byId.get(id)?.scrollTo({ left, behavior: 'instant' });

  const viewBox = (r: DOMRect): Box => ({ x: r.left, y: r.top, width: r.width, height: r.height });
  const clipTo = (b: Box, clip: Box | undefined): Box | undefined =>
    clip ? intersect(b, clip) : b;
  const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };
  const MAX_FIXED_ITEMS = 200;
  /** Text lines and controls in a fixed element, each cut by the boxes around it that clip. */
  const fixedItems = (root: Element): FixedItem[] => {
    const items: FixedItem[] = [];
    const visit = (el: Element, outer: Box | undefined) => {
      if (items.length >= MAX_FIXED_ITEMS || !isHtml(el)) return;
      const cs = C.style(el);
      if (cs.display === 'none' || el.getAttribute('aria-hidden') === 'true') return;
      // People can scroll this box to reach what is past its edge.
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return;
      const shown = isRendered(el) && H.isVisible(el);
      const own =
        cs.overflowX !== 'visible' || cs.overflowY !== 'visible'
          ? (clipTo(viewBox(el.getBoundingClientRect()), outer) ?? NOTHING)
          : outer;
      if (shown) {
        const selector = C.selector(el) ?? '';
        if (el !== root && el.matches(INTERACTIVE)) {
          const b = clipTo(viewBox(el.getBoundingClientRect()), outer);
          if (b) items.push({ selector, kind: 'control', box: b });
        }
        for (const t of ownText(el)) {
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of Array.from(range.getClientRects())) {
            if (r.width < 1 || r.height < 1) continue;
            const b = clipTo(viewBox(r), own);
            if (b) items.push({ selector, kind: 'text', box: b });
          }
        }
      }
      if (el.shadowRoot) for (const c of Array.from(el.shadowRoot.children)) visit(c, own);
      for (const c of Array.from(el.children)) visit(c, own);
    };
    visit(root, undefined);
    return items;
  };
  /** The nearest composed ancestor whose computed `position` is fixed or sticky, if any. */
  const pinnedAncestor = (el: Element, positions: readonly string[]): boolean => {
    for (let p = C.parent(el); p; p = C.parent(p))
      if (positions.includes(C.style(p).position)) return true;
    return false;
  };
  const fixedElements = (max: number): FixedMeasure[] => {
    renderCache.clear();
    const out: FixedMeasure[] = [];
    for (const el of C.elements()) {
      if (out.length >= max) break;
      if (el.ownerDocument !== document || !isHtml(el)) continue;
      const cs = C.style(el);
      if (cs.position !== 'fixed' || pinnedAncestor(el, ['fixed'])) continue;
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
      if (!isRendered(el) || !H.isVisible(el) || C.closest(el, '[aria-hidden="true"]')) continue;
      // A ticker moves its text past the edge on purpose; 2.2.2 covers it.
      if (C.closest(el, 'marquee') || el.querySelector('marquee') || scrollsForever(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      out.push({
        id: idOf(el),
        selector,
        box: viewBox(el.getBoundingClientRect()),
        items: fixedItems(el),
      });
    }
    return out;
  };

  const DIALOG_LIKE = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  /** Sticky to a scrolling box inside the page, not to the viewport. */
  const stickyInScroller = (el: Element): boolean => {
    for (let p = C.parent(el); p && p !== document.body; p = C.parent(p)) {
      const cs = C.style(p);
      if (
        /^(auto|scroll|hidden)$/.test(cs.overflowX) ||
        /^(auto|scroll|hidden)$/.test(cs.overflowY)
      )
        return true;
    }
    return false;
  };
  const pinnedBars = (): PinnedBar[] => {
    renderCache.clear();
    const out: PinnedBar[] = [];
    for (const el of C.elements()) {
      if (el.ownerDocument !== document || !isHtml(el)) continue;
      const position = C.style(el).position;
      if (position !== 'fixed' && position !== 'sticky') continue;
      if (pinnedAncestor(el, ['fixed', 'sticky'])) continue;
      if (el.matches(DIALOG_LIKE) || popoverOpen(el)) continue;
      if (!isRendered(el) || !H.isVisible(el)) continue;
      if (position === 'sticky' && stickyInScroller(el)) continue;
      const selector = C.selector(el);
      if (!selector) continue;
      const r = el.getBoundingClientRect();
      out.push({ selector, position, top: r.top, bottom: r.bottom, width: r.width });
    }
    return out;
  };

  /** Size of a control as the browser draws it with no author styles (SC 2.5.8 exception). */
  const uaSizeCache = new Map<string, { w: number; h: number }>();
  const uaSize = (el: Element): { w: number; h: number } | undefined => {
    if (!el.matches('input, select')) return undefined;
    const key = `${el.tagName}:${(el as HTMLInputElement).type ?? ''}`;
    const hit = uaSizeCache.get(key);
    if (hit) return hit;
    const host = document.createElement('div');
    host.setAttribute('style', 'all: initial; position: absolute; left: -9999px; top: 0;');
    const root = host.attachShadow({ mode: 'open' });
    const probe = document.createElement(el.tagName.toLowerCase());
    if (el instanceof HTMLInputElement) probe.setAttribute('type', el.type);
    root.appendChild(probe);
    document.body.appendChild(host);
    const r = probe.getBoundingClientRect();
    host.remove();
    const size = { w: r.width, h: r.height };
    uaSizeCache.set(key, size);
    return size;
  };

  const IMPLIED_ROLE: Record<string, string> = {
    a: 'link',
    button: 'button',
    summary: 'button',
    select: 'combobox',
    textarea: 'textbox',
  };
  const INPUT_ROLE: Record<string, string> = {
    checkbox: 'checkbox',
    radio: 'radio',
    button: 'button',
    submit: 'button',
    reset: 'button',
    image: 'button',
    range: 'slider',
  };
  const roleOf = (el: Element): string | undefined => {
    const explicit = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0];
    if (explicit) return explicit;
    if (el.localName === 'input') return INPUT_ROLE[(el as HTMLInputElement).type] ?? 'textbox';
    return IMPLIED_ROLE[el.localName];
  };
  /** A simple accessible name, enough to tell two controls apart (not the full algorithm). */
  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = by
        .split(/\s+/)
        .map((ref) => (ref ? (document.getElementById(ref)?.textContent ?? '') : ''))
        .join(' ')
        .trim();
      if (text) return text;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length)
      return Array.from(labels)
        .map((l) => l.textContent ?? '')
        .join(' ')
        .trim();
    const text = (el.textContent ?? '').trim();
    if (text) return text;
    const alt = el.querySelector('img[alt]')?.getAttribute('alt')?.trim();
    return alt || el.getAttribute('title')?.trim() || '';
  };
  const hrefOf = (el: Element): string | undefined => {
    if (el.localName !== 'a') return undefined;
    const raw = (el.getAttribute('href') ?? '').trim();
    if (!raw || raw.startsWith('#') || /^(?:javascript|data|vbscript):/i.test(raw))
      return undefined;
    return (el as HTMLAnchorElement).href;
  };
  /** Inline formatting a plain link or button may hold and still be "just text". */
  const PLAIN_CHILD = new Set(['span', 'b', 'strong', 'i', 'em']);
  const isPlainText = (el: Element): boolean =>
    el.matches('a[href], button, summary') &&
    !el.hasAttribute('role') &&
    Array.from(el.querySelectorAll('*')).every((c) => PLAIN_CHILD.has(c.localName)) &&
    !!(el.textContent ?? '').trim();
  /**
   * SC 2.5.8 tier (#207): which plain targets are drawn at exactly the size the browser gives
   * their text with no author styles. Each gets a copy without `style`, `class` or `id`, laid out
   * in one shadow root (no page style sheet applies there) with only the font family it
   * inherits, all at once so the page is laid out a single time. Returns the ids that match.
   */
  const defaultSized = (els: Element[]): Set<number> => {
    const out = new Set<number>();
    if (!els.length) return out;
    const host = document.createElement('div');
    host.setAttribute('style', 'all: initial; position: absolute; left: -99999px; top: 0;');
    const root = host.attachShadow({ mode: 'open' });
    const copies: [Element, Element][] = [];
    for (const el of els) {
      const copy = el.cloneNode(true) as Element;
      for (const n of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
        n.removeAttribute('style');
        n.removeAttribute('class');
        n.removeAttribute('id');
      }
      const wrap = document.createElement('div');
      const family = el.parentElement ? getComputedStyle(el.parentElement).fontFamily : '';
      if (family) wrap.style.fontFamily = family;
      wrap.appendChild(copy);
      root.appendChild(wrap);
      copies.push([el, copy]);
    }
    document.documentElement.appendChild(host);
    for (const [el, copy] of copies) {
      const a = el.getBoundingClientRect();
      const b = copy.getBoundingClientRect();
      if (Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5)
        out.add(idOf(el));
    }
    host.remove();
    return out;
  };
  const usable = (el: Element): boolean => {
    if (!H.isVisible(el) || !isRendered(el)) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if ((el as HTMLButtonElement).disabled) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  /** The label of a checkbox or radio people can't see, when the label is what is drawn. */
  const hiddenControlLabels = (): Map<Element, Element> => {
    const out = new Map<Element, Element>();
    for (const input of Array.from(
      document.body.querySelectorAll('input[type="checkbox"], input[type="radio"]'),
    )) {
      if ((input as HTMLInputElement).disabled || usable(input)) continue;
      if (input.closest('[aria-hidden="true"], [inert]')) continue;
      const label = Array.from((input as HTMLInputElement).labels ?? []).find(usable);
      if (label && !out.has(label)) out.set(label, input);
    }
    return out;
  };

  const targets = (equivalentSelectors: string[]): TargetInfo[] => {
    renderCache.clear();
    const labelFor = hiddenControlLabels();
    const els = [
      ...Array.from(document.body.querySelectorAll(INTERACTIVE)).filter(usable),
      ...labelFor.keys(),
    ];
    const set = new Set(els);
    const blockOf = (el: Element): Element => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        if (!getComputedStyle(n).display.startsWith('inline')) return n;
      }
      return document.body;
    };
    /** Text in the surrounding block that is not inside a target: "inline in a sentence". */
    const inSentence = (el: Element): boolean => {
      const block = blockOf(el);
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.textContent ?? '').trim()) continue;
        const p = n.parentElement;
        if (!p || SKIP_TEXT.has(p.tagName)) continue;
        if (el.contains(p) || p.closest(INTERACTIVE)) continue;
        return true;
      }
      return false;
    };
    const small = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width < 24 || r.height < 24;
    };
    const plain = defaultSized(els.filter((el) => small(el) && isPlainText(el)));
    return els.map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const input = labelFor.get(el);
      let exempt: TargetInfo['exempt'];
      if (cs.display === 'inline' && inSentence(el)) exempt = 'inline';
      else {
        const ua = uaSize(el);
        if (ua && Math.abs(ua.w - r.width) < 0.5 && Math.abs(ua.h - r.height) < 0.5)
          exempt = 'user-agent';
      }
      const ancestors: number[] = [];
      for (let n = el.parentElement; n; n = n.parentElement)
        if (set.has(n)) ancestors.push(idOf(n));
      const id = idOf(el);
      const href = hrefOf(el);
      const role = input ? roleOf(input) : roleOf(el);
      const name = (input ? nameOf(input) : nameOf(el)).slice(0, 200);
      return {
        id,
        selector: H.selector(el),
        box: pageBox(r),
        ancestors,
        ...(exempt ? { exempt } : {}),
        equivalent: [el, ...(input ? [input] : [])].some((x) =>
          equivalentSelectors.some((s) => {
            try {
              return x.matches(s);
            } catch {
              return false;
            }
          }),
        ),
        authorSized: !plain.has(id),
        ...(href ? { href } : {}),
        ...(role ? { role } : {}),
        ...(name ? { name } : {}),
        ...(input ? { control: H.selector(input) } : {}),
        html: H.snippet(el, 160),
      };
    });
  };

  const hitSamples = (
    id: number,
    reach: number,
    step: number,
  ): [number, number, number][] | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected || step <= 0) return undefined;
    const parts: Element[] = [el];
    if (el.localName === 'input') parts.push(...Array.from((el as HTMLInputElement).labels ?? []));
    if (el.localName === 'label') {
      const control = (el as HTMLLabelElement).control;
      if (control) parts.push(control);
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const out: [number, number, number][] = [];
    for (let y = r.top - reach + step / 2; y < r.bottom + reach; y += step) {
      if (y < 0 || y >= vh) continue;
      for (let x = r.left - reach + step / 2; x < r.right + reach; x += step) {
        if (x < 0 || x >= vw) continue;
        const hit = document.elementFromPoint(x, y);
        const on = !!hit && parts.some((p) => p === hit || p.contains(hit));
        out.push([x - r.left, y - r.top, on ? 1 : 0]);
      }
    }
    return out;
  };

  let circle: HTMLElement | undefined;
  const targetCircle = (box: Box | undefined, diameter: number): void => {
    circle?.remove();
    circle = undefined;
    if (!box) return;
    const c = document.createElement('div');
    const left = box.x + box.width / 2 - diameter / 2;
    const top = box.y + box.height / 2 - diameter / 2;
    c.setAttribute(
      'style',
      `all: initial; position: absolute; left: ${left}px; top: ${top}px; width: ${diameter}px; ` +
        `height: ${diameter}px; box-sizing: border-box; border: 2px solid #d4006a; ` +
        'border-radius: 50%; pointer-events: none; z-index: 2147483647;',
    );
    c.setAttribute('aria-hidden', 'true');
    document.documentElement.appendChild(c);
    circle = c;
  };

  const hasBgImage = (cs: CSSStyleDeclaration) =>
    cs.backgroundImage && cs.backgroundImage !== 'none';
  const alphaOf = (color: string): number => {
    const m = /rgba?\(([^)]+)\)/.exec(color);
    if (!m) {
      if (color === 'transparent') return 0;
      // `oklch(... / 0.5)`, `color(srgb ... / 0)`: modern syntax puts alpha after a slash.
      const slash = /\/\s*([\d.e+-]+)(%?)\s*\)\s*$/i.exec(color);
      return slash ? Number(slash[1]) / (slash[2] ? 100 : 1) : 1;
    }
    const a = (m[1] ?? '').split(/[\s,/]+/).filter(Boolean)[3];
    return a === undefined ? 1 : Number(a.replace('%', '')) / (a.endsWith('%') ? 100 : 1);
  };

  /** Why the text's background is not one solid color, or undefined when it is (axe covers that). */
  const nonSolidReason = (
    el: Element,
    at: { x: number; y: number },
  ): ContrastCandidate['reason'] | undefined => {
    for (let n: Element | null = el; n; n = C.parent(n)) {
      const cs = C.style(n);
      if (hasBgImage(cs)) return 'background-image';
      if (alphaOf(cs.backgroundColor) >= 1) break;
    }
    // The element's own root: a shadow root's hit test returns its content and the page around
    // it; `at` is in the coordinates of the element's own (frame's) viewport.
    const stack = C.root(el).elementsFromPoint(at.x, at.y);
    const start = stack.indexOf(el);
    if (start < 0) return undefined;
    for (const n of stack.slice(start + 1)) {
      const cs = C.style(n);
      if (C.contains(n, el)) {
        if (hasBgImage(cs)) return 'background-image';
        if (alphaOf(cs.backgroundColor) >= 1) return undefined;
        continue;
      }
      if (n.matches(MEDIA) || hasBgImage(cs) || alphaOf(cs.backgroundColor) > 0) return 'overlap';
    }
    return undefined;
  };

  const inViewport = (x: number, y: number, view: Window = window) =>
    x >= 0 && y >= 0 && x < view.innerWidth && y < view.innerHeight;

  /** True when another element (not the text's own element, content or ancestors) covers part of its text. */
  const textObscured = (el: Element, texts: Text[]): boolean => {
    let samples = 0;
    const root = C.root(el);
    const view = C.view(el);
    for (const t of texts) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width < 1 || r.height < 1) continue;
        for (const fx of [0.1, 0.5, 0.9]) {
          const x = r.left + r.width * fx;
          const y = r.top + r.height / 2;
          if (!inViewport(x, y, view)) continue;
          if (++samples > 30) return false;
          const top = root.elementFromPoint(x, y);
          if (top && top !== el && !C.contains(el, top) && !C.contains(top, el)) return true;
        }
      }
    }
    return false;
  };

  /**
   * True when the element's box is drawn over content that is not one of its ancestors (an
   * absolutely positioned tooltip or popover over the page). axe-core gives up on those ("partially
   * overlaps other elements") even when the element paints its own solid background.
   */
  const drawnOverContent = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    const root = C.root(el);
    const view = C.view(el);
    for (const [fx, fy] of [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.5],
      [0.1, 0.9],
      [0.9, 0.9],
    ] as const) {
      const x = r.left + r.width * fx;
      const y = r.top + r.height * fy;
      if (!inViewport(x, y, view)) continue;
      const stack = root.elementsFromPoint(x, y);
      const i = stack.indexOf(el);
      if (i < 0) continue;
      if (stack.slice(i + 1).some((n) => !C.contains(n, el) && !C.contains(el, n))) return true;
    }
    return false;
  };

  /**
   * Mirrors `isSymbolOnlyText` (rules/symbol-contrast.ts), which the page can't import: up to 8
   * code points, no letter or digit in any script, no color emoji.
   */
  const isSymbols = (text: string): boolean => {
    const t = text.trim();
    if (!t || t.length > 16 || Array.from(t).length > 8) return false;
    return !/[\p{L}\p{N}\p{Emoji_Presentation}\uFE0F]/u.test(t);
  };
  const SYMBOL_CONTEXT =
    'a[href], button, [role="button"], [role="link"], td, th, li, label, summary, caption';
  /**
   * True when the symbol is the only visible content of its link, button, cell or list item (or
   * of its parent): text that is visually hidden (`.visually-hidden`) doesn't count, because
   * sighted users only have the symbol.
   */
  const symbolAlone = (el: Element): boolean => {
    const context = C.closest(el, SYMBOL_CONTEXT) ?? C.parent(el) ?? el;
    const walker = el.ownerDocument.createTreeWalker(context, NodeFilter.SHOW_TEXT);
    let shown = '';
    for (let n = walker.nextNode(); n && shown.length <= 64; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || SKIP_TEXT.has(parent.tagName) || !isRendered(parent)) continue;
      shown += n.textContent ?? '';
    }
    return isSymbols(shown);
  };

  const contrastCandidates = (max: number): ContrastCandidates => {
    // `0` switches the check off (the run is then narrowed, not capped).
    if (max <= 0) return { candidates: [], truncated: false, unmeasured: 0 };
    renderCache.clear();
    const out: ContrastCandidate[] = [];
    const symbols: ContrastCandidate[] = [];
    let truncated = false;
    let unmeasured = 0;
    const sx = window.scrollX;
    const sy = window.scrollY;
    // Text in open shadow roots and same-origin frames too (#188): C.elements() walks into them.
    for (const el of C.elements()) {
      if (SKIP_TEXT.has(el.tagName) || el.closest('svg')) continue;
      const texts = ownText(el);
      if (!texts.length || !H.isVisible(el) || !isRendered(el)) continue;
      const cs = C.style(el);
      if (alphaOf(cs.color) === 0) continue;
      // Gradient text and a transparent fill have no one text color to compare: not measured
      // yet, so the page view is marked incomplete instead of passing silently (#188).
      if (
        alphaOf(cs.webkitTextFillColor || cs.color) === 0 ||
        cs.backgroundClip === 'text' ||
        cs.webkitBackgroundClip === 'text'
      ) {
        unmeasured++;
        continue;
      }
      const selector = C.selector(el);
      if (!selector) continue;
      // Ranges and rects of text in a frame are in the frame's viewport: shift them to the top's.
      const shift = C.frame(el);
      let union: Box | undefined;
      for (const t of texts) {
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(t);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width < 1 || r.height < 1) continue;
          const b = pageBox(r);
          b.x += shift.x;
          b.y += shift.y;
          union = union
            ? {
                x: Math.min(union.x, b.x),
                y: Math.min(union.y, b.y),
                width: Math.max(union.x + union.width, b.x + b.width) - Math.min(union.x, b.x),
                height: Math.max(union.y + union.height, b.y + b.height) - Math.min(union.y, b.y),
              }
            : b;
        }
      }
      if (!union) continue;
      const first = el.ownerDocument.createRange();
      first.selectNodeContents(texts[0] as Text);
      const fr = first.getClientRects()[0];
      if (!fr) continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const fr2 = first.getClientRects()[0] ?? fr;
      // axe-core leaves text that is only symbols open on any background (#188).
      const symbolOnly = isSymbols(texts.map((t) => t.textContent ?? '').join(''));
      const reason =
        nonSolidReason(el, { x: fr2.x + fr2.width / 2, y: fr2.y + fr2.height / 2 }) ??
        (textObscured(el, texts) ? 'obscured' : drawnOverContent(el) ? 'overlap' : undefined) ??
        (symbolOnly ? 'solid' : undefined);
      if (!reason) continue;
      // Every slot is taken and one more candidate was found: the cap left text unmeasured.
      if (out.length >= max) {
        truncated = true;
        break;
      }
      let opacity = 1;
      for (let n: Element | null = el; n; n = C.parent(n)) opacity *= Number(C.style(n).opacity);
      const candidate: ContrastCandidate = {
        id: idOf(el),
        selector,
        clip: union,
        color: cs.webkitTextFillColor || cs.color,
        opacity,
        fontSize: parseFloat(cs.fontSize),
        fontWeight: Number(cs.fontWeight) || 400,
        reason,
        text: (el.textContent ?? '').trim().slice(0, 80),
        ...(symbolOnly ? { symbols: { alone: symbolAlone(el) } } : {}),
      };
      // Symbols take only the slots text on images, gradients and overlaps leaves free.
      if (!symbolOnly) out.push(candidate);
      else if (symbols.length <= max) symbols.push(candidate);
    }
    window.scrollTo(sx, sy);
    const room = Math.max(0, max - out.length);
    if (symbols.length > room) truncated = true;
    return { candidates: [...out, ...symbols.slice(0, room)], truncated, unmeasured };
  };

  const nonTextCandidates = (max: number): NonTextCandidate[] => {
    renderCache.clear();
    const out: NonTextCandidate[] = [];
    const inputs =
      'input:not([type]), input[type="text"], input[type="email"], input[type="password"], input[type="search"], ' +
      'input[type="tel"], input[type="url"], input[type="number"], input[type="date"], select, textarea';
    for (const el of Array.from(
      document.body.querySelectorAll(`${inputs}, button, [role="button"]`),
    )) {
      if (out.length >= max) break;
      if (!H.isVisible(el) || !isRendered(el) || (el as HTMLButtonElement).disabled) continue;
      if (el.closest('[aria-hidden="true"], [inert]')) continue;
      let kind: NonTextCandidate['kind'];
      if (el.matches(inputs)) kind = 'input';
      else {
        const label = ((el as HTMLElement).innerText ?? '').trim();
        if (label) continue;
        if (!el.querySelector('svg, img') && !hasBgImage(getComputedStyle(el))) continue;
        kind = 'icon-button';
      }
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      out.push({
        id: idOf(el),
        selector: H.selector(el),
        box: pageBox(r),
        borders: {
          top: parseFloat(cs.borderTopWidth) || 0,
          right: parseFloat(cs.borderRightWidth) || 0,
          bottom: parseFloat(cs.borderBottomWidth) || 0,
          left: parseFloat(cs.borderLeftWidth) || 0,
        },
        borderColors: {
          top: cs.borderTopColor,
          right: cs.borderRightColor,
          bottom: cs.borderBottomColor,
          left: cs.borderLeftColor,
        },
        shadow: cs.boxShadow !== 'none',
        kind,
      });
    }
    return out;
  };

  const REVEAL_PROPS = [
    'display',
    'visibility',
    'opacity',
    'transform',
    'clip',
    'clip-path',
    'max-height',
    'height',
    'left',
    'top',
    'right',
    'bottom',
    'inset',
  ];
  const splitTopLevel = (s: string, sep: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let cur = '';
    for (const ch of s) {
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === sep && depth === 0) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const PSEUDO = /:(hover|focus-within|focus-visible|focus)\b/;
  /** "a.tip:hover > .bubble" -> "a.tip" (only when something after the pseudo is revealed). */
  const triggerFromSelector = (sel: string): string | undefined => {
    const m = PSEUDO.exec(sel);
    if (!m) return undefined;
    let end = m.index + m[0].length;
    let depth = 0;
    while (end < sel.length) {
      const ch = sel.charAt(end);
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (depth === 0 && /[\s>+~]/.test(ch)) break;
      end++;
    }
    const rest = sel.slice(end).trim();
    if (!rest) return undefined;
    const trigger = sel.slice(0, end).replace(new RegExp(PSEUDO.source, 'g'), '').trim();
    return trigger || undefined;
  };
  const cssTriggers = (): string[] => {
    const out = new Set<string>();
    const visit = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule) {
          if (!PSEUDO.test(rule.selectorText)) continue;
          if (!REVEAL_PROPS.some((p) => rule.style.getPropertyValue(p))) continue;
          for (const s of splitTopLevel(rule.selectorText, ',')) {
            const t = triggerFromSelector(s.trim());
            if (t) out.add(t);
          }
        } else if ('cssRules' in rule) {
          visit((rule as CSSGroupingRule).cssRules);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        visit(sheet.cssRules);
      } catch {
        // Cross-origin stylesheet: rules are not readable.
      }
    }
    return [...out];
  };

  const hoverTriggers = (max: number): HoverTrigger[] => {
    renderCache.clear();
    const out: HoverTrigger[] = [];
    const seen = new Set<Element>();
    const add = (el: Element, source: HoverTrigger['source']) => {
      if (out.length >= max || seen.has(el) || !H.isVisible(el) || !isRendered(el)) return;
      seen.add(el);
      out.push({ id: idOf(el), selector: H.selector(el), source });
    };
    for (const t of cssTriggers()) {
      try {
        for (const el of Array.from(document.body.querySelectorAll(t))) add(el, 'css');
      } catch {
        // Selector the engine can't evaluate; skip.
      }
    }
    for (const el of Array.from(document.body.querySelectorAll('[aria-describedby]'))) {
      const refs = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      const hidden = refs.some((r) => {
        const d = document.getElementById(r);
        return d && !H.isVisible(d);
      });
      if (hidden) add(el, 'describedby');
    }
    for (const el of Array.from(
      document.body.querySelectorAll(
        '[data-tooltip], [data-tippy-content], [data-bs-toggle="tooltip"]',
      ),
    ))
      add(el, 'data-attr');
    return out;
  };

  const viewportBox = (id: number): Box | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };

  const textViewportBox = (id: number): Box | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    // Scrolling moves the frames too, so their offset is read after it.
    const shift = C.frame(el);
    let union: Box | undefined;
    for (const t of ownText(el)) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(t);
      for (const fr of Array.from(range.getClientRects())) {
        if (fr.width < 1 || fr.height < 1) continue;
        const r = { x: fr.x + shift.x, y: fr.y + shift.y, width: fr.width, height: fr.height };
        union = union
          ? {
              x: Math.min(union.x, r.x),
              y: Math.min(union.y, r.y),
              width: Math.max(union.x + union.width, r.x + r.width) - Math.min(union.x, r.x),
              height: Math.max(union.y + union.height, r.y + r.height) - Math.min(union.y, r.y),
            }
          : r;
      }
    }
    return union;
  };

  const frameBounds = (id: number): Box | undefined => {
    const el = byId.get(id);
    return el && el.isConnected ? C.frame(el).bounds : undefined;
  };

  const viewportSize = () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  });

  /** In the top layer: a modal dialog or an open popover. */
  const inTopLayer = (el: Element): boolean => {
    try {
      return el.matches(':modal, :popover-open');
    } catch {
      // A browser without those selectors.
      return el.matches('dialog[open]');
    }
  };

  const controlView = (id: number): { box: Box; bounds: Box } | undefined => {
    const box = viewportBox(id);
    const el = byId.get(id);
    if (!box || !el) return undefined;
    let left = 0;
    let top = 0;
    let right = document.documentElement.clientWidth;
    let bottom = document.documentElement.clientHeight;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const r = a.getBoundingClientRect();
        // The padding box: inside the borders, without scrollbars.
        const x = r.left + a.clientLeft;
        const y = r.top + a.clientTop;
        left = Math.max(left, x);
        top = Math.max(top, y);
        right = Math.min(right, x + a.clientWidth);
        bottom = Math.min(bottom, y + a.clientHeight);
      }
      // Ancestors above the top layer or a fixed box don't clip it.
      if (inTopLayer(a) || cs.position === 'fixed') break;
    }
    return {
      box,
      bounds: {
        x: left,
        y: top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      },
    };
  };

  const focus = (id: number) => (byId.get(id) as HTMLElement | undefined)?.focus?.();
  const blur = () => (document.activeElement as HTMLElement | null)?.blur?.();
  const blurIfFocused = (id: number): boolean => {
    const el = byId.get(id);
    const active = document.activeElement;
    if (!el || !active || active === document.body || !el.contains(active)) return false;
    (active as HTMLElement).blur?.();
    return true;
  };

  let savedScroll: Array<[Element, number, number]> = [];
  let savedWindowScroll: [number, number] = [0, 0];
  let savedFrameScroll: Array<[Window, number, number]> = [];
  const saveScroll = () => {
    savedWindowScroll = [window.scrollX, window.scrollY];
    savedScroll = [];
    // Scrollers in shadow roots and frames too: text there is scrolled into view as well.
    const els = new Set([
      ...Array.from(document.querySelectorAll('*')),
      ...C.elements().filter((el) => C.root(el) !== document),
    ]);
    for (const el of els) {
      if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
        savedScroll.push([el, el.scrollLeft, el.scrollTop]);
    }
    savedFrameScroll = [];
    for (const d of C.frameDocuments()) {
      const v = d.defaultView;
      if (v) savedFrameScroll.push([v, v.scrollX, v.scrollY]);
    }
  };
  const restoreScroll = () => {
    for (const [el, left, top] of savedScroll) {
      if (el.isConnected && (el.scrollLeft !== left || el.scrollTop !== top))
        el.scrollTo({ left, top, behavior: 'instant' });
    }
    for (const [v, x, y] of savedFrameScroll) {
      if (!v.closed && (v.scrollX !== x || v.scrollY !== y))
        v.scrollTo({ left: x, top: y, behavior: 'instant' });
    }
    const [x, y] = savedWindowScroll;
    if (window.scrollX !== x || window.scrollY !== y)
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
  };

  const HIDE_STYLE_ID = 'ca11y-visual-hide';
  const HIDE_CSS =
    '[data-ca11y-hide]{color:transparent!important;-webkit-text-fill-color:transparent!important;' +
    'text-decoration-color:transparent!important;transition:none!important}';
  /** Shadow roots and frame documents that already have the hide rule. */
  const hideRoots = new WeakSet<Node>();
  /**
   * A document's style sheet doesn't reach into shadow roots, and each frame has its own, so the
   * rule is added to the root the element is in. Adopted, not a <style> element, so no node is
   * added next to the component's own content (where it could change `:last-child` and the like
   * between the two shots).
   */
  const addHideRule = (root: Document | ShadowRoot) => {
    if (hideRoots.has(root)) return;
    hideRoots.add(root);
    const doc = root.nodeType === 9 ? (root as Document) : (root.ownerDocument ?? document);
    try {
      const Sheet = (doc.defaultView ?? window).CSSStyleSheet;
      const sheet = new Sheet();
      sheet.replaceSync(HIDE_CSS);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } catch {
      const s = doc.createElement('style');
      s.textContent = HIDE_CSS;
      (root.nodeType === 9 ? (doc.head ?? doc.documentElement) : root).appendChild(s);
    }
  };
  const setHidden = (id: number, hidden: boolean) => {
    if (!document.getElementById(HIDE_STYLE_ID)) {
      const s = document.createElement('style');
      s.id = HIDE_STYLE_ID;
      s.textContent = HIDE_CSS;
      document.head.appendChild(s);
    }
    const el = byId.get(id);
    if (!el) return;
    const root = C.root(el);
    if (root !== document) addHideRule(root);
    if (hidden) el.setAttribute('data-ca11y-hide', '');
    else el.removeAttribute('data-ca11y-hide');
  };

  // The raw style attribute (null when there was none), so restoring puts back the exact text:
  // a CSSOM round trip rewrites it (adds ';', leaves an empty style="") and pages can notice.
  const savedFonts = new Map<HTMLElement, string | null>();
  const scaleFonts = (factor: number) => {
    // Root and body too, so rem-based sizes grow like they do with the browser's text size setting.
    const els = [document.documentElement, document.body, ...all()].filter(
      (e): e is HTMLElement => e instanceof HTMLElement,
    );
    const sizes = els.map((e) => parseFloat(getComputedStyle(e).fontSize));
    els.forEach((e, i) => {
      const size = sizes[i];
      if (!size) return;
      if (!savedFonts.has(e)) savedFonts.set(e, e.getAttribute('style'));
      e.style.setProperty('font-size', `${size * factor}px`, 'important');
    });
  };
  const restoreFonts = () => {
    for (const [e, attr] of savedFonts) {
      if (attr === null) e.removeAttribute('style');
      else e.setAttribute('style', attr);
    }
    savedFonts.clear();
  };

  const SPACING_ID = 'ca11y-visual-text-spacing';
  // WCAG 1.4.12 metrics, as in the W3C-referenced text spacing bookmarklet.
  const SPACING_CSS =
    '*,*::before,*::after{line-height:1.5!important;letter-spacing:0.12em!important;word-spacing:0.16em!important}' +
    'p{margin-bottom:2em!important}';
  /** The same values, for style attributes that set a property with !important ([property, value, only on]). */
  const SPACING_INLINE: [string, string, string?][] = [
    ['line-height', '1.5'],
    ['letter-spacing', '0.12em'],
    ['word-spacing', '0.16em'],
    ['margin-bottom', '2em', 'p'],
  ];
  const spacingStyles: Element[] = [];
  const spacingSheets: { root: ShadowRoot; sheet: CSSStyleSheet }[] = [];
  const spacingAttrs = new Map<HTMLElement, string>();
  const setTextSpacing = (on: boolean) => {
    document.getElementById(SPACING_ID)?.remove();
    for (const s of spacingStyles.splice(0)) s.remove();
    for (const { root, sheet } of spacingSheets.splice(0))
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== sheet);
    for (const [el, attr] of spacingAttrs) el.setAttribute('style', attr);
    spacingAttrs.clear();
    if (!on) return;
    const s = document.createElement('style');
    s.id = SPACING_ID;
    s.textContent = SPACING_CSS;
    document.head.appendChild(s);
    // A document's style sheet doesn't reach into shadow roots, and each frame has its own (#212).
    for (const doc of C.frameDocuments()) {
      const fs = doc.createElement('style');
      fs.textContent = SPACING_CSS;
      (doc.head ?? doc.documentElement).appendChild(fs);
      spacingStyles.push(fs);
    }
    for (const el of C.elements()) {
      const root = el.shadowRoot;
      if (root) {
        try {
          const sheet = new (el.ownerDocument.defaultView ?? window).CSSStyleSheet();
          sheet.replaceSync(SPACING_CSS);
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
          spacingSheets.push({ root, sheet });
        } catch {
          const rs = el.ownerDocument.createElement('style');
          rs.textContent = SPACING_CSS;
          root.appendChild(rs);
          spacingStyles.push(rs);
        }
      }
      // An inline !important beats every style sheet, ours too, so it gets the values inline.
      if (!isHtml(el) || !el.hasAttribute('style')) continue;
      for (const [prop, value, only] of SPACING_INLINE) {
        if (only && el.localName !== only) continue;
        if (el.style.getPropertyPriority(prop) !== 'important') continue;
        if (!spacingAttrs.has(el)) spacingAttrs.set(el, el.getAttribute('style') ?? '');
        el.style.setProperty(prop, value, 'important');
      }
    }
  };

  let visible = new Set<Element>();
  const shown = (el: Element): boolean => {
    if (!H.isVisible(el)) return false;
    const c = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    return c ? c.call(el, { opacityProperty: true, visibilityProperty: true }) : true;
  };
  const snapshotVisible = () => {
    visible = new Set(all().filter(shown));
  };
  const newlyVisible = (): NewContent[] => {
    const fresh = all().filter((el) => !visible.has(el) && shown(el));
    const freshSet = new Set(fresh);
    const roots = fresh.filter((el) => !el.parentElement || !freshSet.has(el.parentElement));
    return roots
      .filter((el) => hasVisibleText(el) || el.querySelector('img, svg'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        // In-flow content only has its own ancestors underneath; anything else under it is covered.
        let obscures = false;
        for (const fx of [0.2, 0.5, 0.8]) {
          for (const fy of [0.2, 0.5, 0.8]) {
            const x = r.x + r.width * fx;
            const y = r.y + r.height * fy;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            // Only what is painted below the content counts: elements above it at this point
            // (an open menu or a sticky bar) cover the content, not the other way round.
            const stack = document.elementsFromPoint(x, y);
            // (Content with pointer-events: none is not in the stack at all; then everything there
            // is treated as underneath, as before.)
            const at = stack.findIndex((n) => el.contains(n));
            const under = stack.slice(Math.max(at, 0)).find((n) => !el.contains(n));
            if (!under || under === document.body || under === document.documentElement) continue;
            if (under.contains(el)) continue;
            // Text only counts where the point is on its glyph line boxes: an element's padding
            // (e.g. space a heading reserves for a hover-revealed anchor icon) hides nothing.
            if (ownTextAt(under, x, y) || under.matches(`${INTERACTIVE}, img`)) obscures = true;
          }
        }
        return {
          id: idOf(el),
          selector: H.selector(el),
          box: pageBox(r),
          obscures,
          isError: !!el.closest('[role="alert"], [aria-invalid="true"]'),
        };
      });
  };
  const visibleIds = (list: number[]): boolean[] =>
    list.map((id) => {
      const el = byId.get(id);
      return !!el && el.isConnected && shown(el);
    });

  // --- SC 1.4.1: links told apart from the text around them by color alone ---------------------
  const isInlineBox = (el: Element) => {
    const d = getComputedStyle(el).display;
    return d === 'inline' || d === 'contents';
  };
  /** The element itself when it is a block, else its nearest ancestor that is not inline. */
  const blockFrom = (el: Element | null): Element | null => {
    let n = el;
    while (n && n !== document.body && isInlineBox(n)) n = n.parentElement;
    return n;
  };
  const visibleSide = (width: string, style: string, color: string) =>
    parseFloat(width) > 0 &&
    style !== 'none' &&
    style !== 'hidden' &&
    !/^rgba\(.*,\s*0\)$/.test(color) &&
    color !== 'transparent';
  const hasBorder = (cs: CSSStyleDeclaration) =>
    visibleSide(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor) ||
    visibleSide(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor) ||
    visibleSide(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor) ||
    visibleSide(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor) ||
    cs.outlineStyle === 'auto' ||
    visibleSide(cs.outlineWidth, cs.outlineStyle, cs.outlineColor);
  const decorates = (cs: CSSStyleDeclaration) =>
    cs.textDecorationLine !== 'none' &&
    cs.textDecorationLine !== '' &&
    !/^rgba\(.*,\s*0\)$/.test(cs.textDecorationColor);
  /** `from` and its ancestors below `block`. */
  const chain = (from: Element, block: Element): Element[] => {
    const out: Element[] = [];
    for (let n: Element | null = from; n && n !== block; n = n.parentElement) out.push(n);
    return out;
  };
  const textStyle = (el: Element, block: Element, withDescendants: boolean): LinkTextStyle => {
    const cs = getComputedStyle(el);
    const fill = cs.getPropertyValue('-webkit-text-fill-color');
    const up = [...chain(el, block), block];
    let decorated = up.some((n) => decorates(getComputedStyle(n)));
    if (!decorated && withDescendants)
      decorated = Array.from(el.querySelectorAll('*')).some((n) => decorates(getComputedStyle(n)));
    return {
      color: fill && fill !== cs.color ? fill : cs.color,
      decorated,
      border: hasBorder(cs),
      boxShadow: cs.boxShadow !== 'none',
      textShadow: cs.textShadow !== 'none',
      background: cs.backgroundColor,
      backgroundImage: cs.backgroundImage !== 'none',
      fontWeight: Number(cs.fontWeight) || 400,
      fontStyle: cs.fontStyle,
      fontFamily: cs.fontFamily,
      fontSize: parseFloat(cs.fontSize) || 0,
      textTransform: cs.textTransform,
      fontVariantCaps: cs.fontVariantCaps,
      repainted: chain(el, block).some((n) => {
        const s = getComputedStyle(n);
        return Number(s.opacity) < 1 || s.filter !== 'none' || s.mixBlendMode !== 'normal';
      }),
    };
  };
  const pseudoIcon = (el: Element, which: '::before' | '::after') => {
    const ps = getComputedStyle(el, which);
    const c = ps.content;
    if (!c || c === 'none' || c === 'normal' || ps.display === 'none') return false;
    // Visually hidden text ("opens in a new tab") is not a cue anyone sees.
    if (
      ps.visibility === 'hidden' ||
      Number(ps.opacity) === 0 ||
      parseFloat(ps.fontSize) === 0 ||
      /rect\(\s*0/.test(ps.clip) ||
      /inset\(\s*50%/.test(ps.clipPath)
    )
      return false;
    if (c !== '""' && c !== "''") return true;
    // An empty pseudo-element is a cue only when it paints something (a drawn underline or icon).
    return (
      ps.backgroundImage !== 'none' ||
      !/^rgba\(.*,\s*0\)$/.test(ps.backgroundColor) ||
      hasBorder(ps)
    );
  };
  const hasIcon = (el: Element) =>
    pseudoIcon(el, '::before') ||
    pseudoIcon(el, '::after') ||
    Array.from(el.querySelectorAll('img, svg, picture, canvas, [role="img"]')).some((i) => {
      const r = i.getBoundingClientRect();
      return r.width >= 4 && r.height >= 4 && isRendered(i) && H.isVisible(i);
    });
  const WORD = /[\p{L}\p{N}]{2}/u;
  const linkBlocks = new Map<number, Element>();

  const linkCandidates = (max: number): LinkCandidate[] => {
    renderCache.clear();
    const out: LinkCandidate[] = [];
    for (const a of Array.from(document.querySelectorAll('a[href], [role="link"]'))) {
      if (out.length >= max) break;
      if (getComputedStyle(a).display !== 'inline' || a.closest('svg')) continue;
      // A hover style must not be read as the resting one.
      if (a.matches(':hover')) continue;
      if (a.parentElement?.closest(INTERACTIVE)) continue;
      if (document.activeElement && a.contains(document.activeElement)) continue;
      const name = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!WORD.test(name) || !isRendered(a) || !H.isVisible(a)) continue;
      const block = blockFrom(a.parentElement);
      if (!block) continue;
      // Text in the same block (the same run of lines) that is not part of any control.
      const around: Text[] = [];
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement;
        if (!parent || SKIP_TEXT.has(parent.tagName) || parent.closest(`${INTERACTIVE}, svg`))
          continue;
        if (!WORD.test(n.textContent ?? '') || blockFrom(parent) !== block) continue;
        if (!isRendered(parent) || !H.isVisible(parent)) continue;
        around.push(n as Text);
      }
      if (!around.length) continue;
      const linkRects = Array.from(a.getClientRects());
      const onLine = around.filter((t) => {
        const range = document.createRange();
        range.selectNodeContents(t);
        return Array.from(range.getClientRects()).some((r) =>
          linkRects.some((l) => {
            const overlap = Math.min(r.bottom, l.bottom) - Math.max(r.top, l.top);
            return overlap > 0.5 * Math.min(r.height, l.height);
          }),
        );
      });
      const chars = (t: Text) => (t.textContent ?? '').replace(/\s+/g, ' ').trim().length;
      const lineChars = onLine.reduce((n, t) => n + chars(t), 0);
      // The body text: the element that holds the most characters around the link, so a bold
      // "Note:" at the start of the line is not taken for it.
      const byParent = new Map<Element, number>();
      for (const t of around) {
        const p = t.parentElement as Element;
        byParent.set(p, (byParent.get(p) ?? 0) + chars(t));
      }
      const ref = [...byParent.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (!ref) continue;
      const id = idOf(a);
      linkBlocks.set(id, block);
      out.push({
        id,
        selector: H.selector(a),
        name: name.length > 60 ? `${name.slice(0, 59)}…` : name,
        inSentence: lineChars > name.length,
        link: textStyle(a, block, true),
        block: textStyle(block, block, false),
        text: textStyle(ref, block, false),
        textIsBlock: ref === block || !isInlineBox(ref),
        icon: hasIcon(a),
      });
    }
    return out;
  };
  const linkStyle = (
    id: number,
  ): { style: LinkTextStyle; hovered: boolean; focused: boolean } | undefined => {
    const el = byId.get(id);
    const block = linkBlocks.get(id);
    if (!el || !block || !el.isConnected) return undefined;
    return {
      style: textStyle(el, block, true),
      hovered: el.matches(':hover'),
      focused: !!document.activeElement && el.contains(document.activeElement),
    };
  };
  const linkPoint = (id: number): { x: number; y: number } | undefined => {
    const el = byId.get(id);
    if (!el || !el.isConnected) return undefined;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const r = el.getClientRects()[0];
    if (!r || r.width < 1 || r.height < 1) return undefined;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return hit && el.contains(hit) ? { x, y } : undefined;
  };

  const probe: VisualProbe = {
    clipping,
    renderedTextIds,
    fontSizes,
    defaultFontSizes,
    textBoxes,
    inlineSpacing,
    element,
    reflow,
    contentItems,
    click,
    toggleOpen,
    scrollLeftOf,
    setScrollLeft,
    fixedElements,
    pinnedBars,
    targets,
    hitSamples,
    targetCircle,
    contrastCandidates,
    nonTextCandidates,
    hoverTriggers,
    linkCandidates,
    linkStyle,
    linkPoint,
    viewportBox,
    textViewportBox,
    frameBounds,
    viewportSize,
    controlView,
    focus,
    blur,
    blurIfFocused,
    saveScroll,
    restoreScroll,
    setHidden,
    scaleFonts,
    restoreFonts,
    setTextSpacing,
    snapshotVisible,
    newlyVisible,
    visibleIds,
  };
  Object.defineProperty(window, '__ca11yVisual', { value: probe, configurable: true });
}

/**
 * Installs `window.__clearA11y`, `window.__ca11yComposed` and `window.__ca11yVisual` (idempotent).
 * Each child frame gets the shared helpers too, so elements in a same-origin frame get selectors
 * built the same way as the top document's. A frame that can't take them (detached, cross-origin
 * and gone) is skipped; its elements then have no selector and are not measured.
 */
export async function ensureProbe(page: Page): Promise<void> {
  await ensureHelpers(page);
  await Promise.all(
    page
      .frames()
      .filter((f) => f !== page.mainFrame())
      .map((f) => f.evaluate(installHelpers).catch(() => undefined)),
  );
  await page.evaluate(installComposedTree);
  await page.evaluate(installVisualProbe);
}
