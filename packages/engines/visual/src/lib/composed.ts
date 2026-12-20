import type { Box } from './geometry.js';

/**
 * The page as people see it, across the boundaries `document.querySelectorAll` stops at: open
 * shadow roots (web components) and same-origin frames. Installed as `window.__ca11yComposed` by
 * `ensureProbe(page)`, before the visual probe, so every in-page check can walk the same tree.
 *
 * Frames are reached through `contentDocument`, so only same-origin frames (including `srcdoc`
 * and `about:blank`) are walked; a cross-origin frame is a separate document the page's own
 * scripts can't read either. Closed shadow roots are not reachable and are not walked.
 */
export interface ComposedTree {
  /**
   * Every element under `document.body`, in tree order, with the content of each open shadow root
   * right after its host (before the host's light children) and the content of each same-origin
   * frame's `<body>` right after the frame element. `<html>` and `<body>` themselves are left out,
   * in frames too, like `document.body.querySelectorAll('*')`.
   */
  elements(): Element[];
  /** The documents of the same-origin frames, nested ones too (not the top document). */
  frameDocuments(): Document[];
  /** The parent element, else the shadow host, else (for a frame's root element) the frame element. */
  parent(el: Element): Element | null;
  /** True when `ancestor` is `el` or one of its composed ancestors (`parent`, repeated). */
  contains(ancestor: Element, el: Element): boolean;
  /** The nearest composed ancestor (or `el` itself) matching `selector`. */
  closest(el: Element, selector: string): Element | null;
  /** The element's own root: its document, or the shadow root it is in. */
  root(el: Element): Document | ShadowRoot;
  /** The element's computed style, from its own document's window. */
  style(el: Element): CSSStyleDeclaration;
  /** The window of the element's own document (a frame's window for content in a frame). */
  view(el: Element): Window;
  /**
   * Where the element's frame shows its content, in top-viewport coordinates: the offset to add to
   * the element's own viewport coordinates (`getBoundingClientRect`, ranges), and the part of the
   * top viewport the frame's content box covers (cut by every frame around it). For an element of
   * the top document the offset is 0 and `bounds` is undefined.
   */
  frame(el: Element): { x: number; y: number; bounds?: Box };
  /**
   * The shared selector (`window.__clearA11y.deepSelector`) of the element in its own document,
   * prefixed by its frames' selectors and joined with ` >>> `, the way axe-core's frame and
   * shadow targets are flattened: `#hero >>> #title` (shadow root), `#promo-frame >>> #title`
   * (frame). Undefined when a frame's document has no shared helpers installed.
   */
  selector(el: Element): string | undefined;
}

declare global {
  interface Window {
    /** Installed by `ensureProbe(page)` (engine-visual). */
    __ca11yComposed: ComposedTree;
  }
}

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Elements in a frame belong to another realm, so nothing here uses `instanceof` on them.
 */
export function installComposedTree(): void {
  if (Object.prototype.hasOwnProperty.call(window, '__ca11yComposed')) return;
  const DOCUMENT_NODE = 9;
  const FRAGMENT_NODE = 11;

  const isFrame = (el: Element) => el.localName === 'iframe' || el.localName === 'frame';
  /** A same-origin frame's document, or null (cross-origin, not loaded, or no body yet). */
  const frameDocument = (el: Element): Document | null => {
    try {
      const doc = (el as HTMLIFrameElement).contentDocument;
      return doc && doc.body ? doc : null;
    } catch {
      return null;
    }
  };
  const viewOf = (el: Element): Window => el.ownerDocument.defaultView ?? window;
  /** The frame element that holds the element's document, or null for the top document. */
  const frameElementOf = (el: Element): Element | null => {
    const view = el.ownerDocument.defaultView;
    if (!view || view === window) return null;
    try {
      return view.frameElement;
    } catch {
      return null;
    }
  };

  const elements = (): Element[] => {
    const out: Element[] = [];
    const visit = (parent: Element | ShadowRoot) => {
      for (const child of Array.from(parent.children)) {
        out.push(child);
        // `shadowRoot` is null for closed roots and for the browser's own (an <input>'s parts).
        if (child.shadowRoot) visit(child.shadowRoot);
        if (isFrame(child)) {
          const doc = frameDocument(child);
          if (doc?.body) visit(doc.body);
        }
        visit(child);
      }
    };
    if (document.body) visit(document.body);
    return out;
  };

  const frameDocuments = (): Document[] =>
    elements()
      .filter(isFrame)
      .map(frameDocument)
      .filter((d): d is Document => !!d);

  const root = (el: Element): Document | ShadowRoot => el.getRootNode() as Document | ShadowRoot;

  const parent = (el: Element): Element | null => {
    if (el.parentElement) return el.parentElement;
    const r = el.getRootNode();
    if (r.nodeType === FRAGMENT_NODE && 'host' in r) return (r as ShadowRoot).host;
    if (r.nodeType === DOCUMENT_NODE) return frameElementOf(el);
    return null;
  };

  const contains = (ancestor: Element, el: Element): boolean => {
    if (ancestor.contains(el)) return true;
    for (let n = parent(el); n; n = parent(n)) if (n === ancestor) return true;
    return false;
  };

  const closest = (el: Element, selector: string): Element | null => {
    for (let n: Element | null = el; n; n = parent(n)) if (n.matches(selector)) return n;
    return null;
  };

  const style = (el: Element): CSSStyleDeclaration => viewOf(el).getComputedStyle(el);

  const frame = (el: Element): { x: number; y: number; bounds?: Box } => {
    // Frames from the outermost in.
    const chain: Element[] = [];
    for (let f = frameElementOf(el); f; f = frameElementOf(f)) chain.unshift(f);
    let x = 0;
    let y = 0;
    let bounds: Box | undefined;
    for (const f of chain) {
      const r = f.getBoundingClientRect();
      const cs = style(f);
      const pl = parseFloat(cs.paddingLeft) || 0;
      const pt = parseFloat(cs.paddingTop) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      const pb = parseFloat(cs.paddingBottom) || 0;
      // The content box: inside the border and padding, without scrollbars.
      const box: Box = {
        x: x + r.left + f.clientLeft + pl,
        y: y + r.top + f.clientTop + pt,
        width: Math.max(0, f.clientWidth - pl - pr),
        height: Math.max(0, f.clientHeight - pt - pb),
      };
      if (bounds) {
        const left = Math.max(bounds.x, box.x);
        const top = Math.max(bounds.y, box.y);
        const right = Math.min(bounds.x + bounds.width, box.x + box.width);
        const bottom = Math.min(bounds.y + bounds.height, box.y + box.height);
        bounds = {
          x: left,
          y: top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      } else bounds = box;
      x = box.x;
      y = box.y;
    }
    return bounds ? { x, y, bounds } : { x, y };
  };

  const selector = (el: Element): string | undefined => {
    const parts: string[] = [];
    for (let n: Element | null = el; n; n = frameElementOf(n)) {
      const helpers = viewOf(n).__clearA11y;
      if (!helpers) return undefined;
      parts.unshift(helpers.deepSelector(n));
    }
    return parts.join(' >>> ');
  };

  const tree: ComposedTree = {
    elements,
    frameDocuments,
    parent,
    contains,
    closest,
    root,
    style,
    view: viewOf,
    frame,
    selector,
  };
  Object.defineProperty(window, '__ca11yComposed', { value: tree, configurable: true });
}
