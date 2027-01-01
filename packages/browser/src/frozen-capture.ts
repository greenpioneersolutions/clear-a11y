import type { CDPSession, Page } from 'playwright';
import {
  capturedArea,
  checkMaskedDifference,
  readBoxes,
  type MaskRead,
  type ScreenshotArea,
} from './mask-pixels.js';

/**
 * The masked capture on a frozen page (ADR 0035, Amendment 5). Over the Chrome DevTools Protocol
 * (Chromium only; masked shots elsewhere are already refused), one capture per page at a time:
 *
 * 0. a running view transition, whose snapshots of the old page can't be masked, is waited for
 *    (at most `MASK_VIEW_TRANSITION_WAIT_MS`) before freezing; one still running, or one found
 *    right before or after the stored capture, refuses the shot;
 * 1. the page's animation timeline is paused (`Animation.setPlaybackRate` 0), so no CSS animation
 *    or transition moves anything while the shot is taken, including one that our own layer
 *    starts (`html:has(...)` reacting to it); SVG (SMIL) animations are paused too;
 * 2. in an isolated world (`Page.createIsolatedWorld`: the page's scripts can't patch its
 *    `getBoundingClientRect` or DOM methods), every masked element is found and measured, and an
 *    opaque box of the mask colour is drawn over each, in one top-layer popover whose `::backdrop`
 *    and pseudo-elements must draw nothing;
 * 3. the boxes are read again, the area is captured (`Page.captureScreenshot`, PNG, a clip of whole
 *    CSS pixels: the stored image), and the boxes are read again;
 * 4. the masked content is hidden with inline `!important` styles (and the paint of elements
 *    hidden whole outside their boxes is measured), the same area is captured again, the boxes
 *    are read, and the styles are put back; when the two captures differ outside the masked boxes
 *    and those areas, two more captures with nothing hidden are taken, each followed by a read,
 *    to find what changes by itself (`checkMaskedDifference`);
 * 5. whatever happened, the styles are put back, the layer is removed, SVG animations resume and
 *    the playback rate is put back, when this capture changed it; a step of that clean-up that
 *    fails or times out throws `MaskCleanupError` instead of the result.
 *
 * The caller compares the reads (`compareMaskReads`), checks the image (`checkMaskedImage`) and
 * the captures against each other (`checkMaskedDifference`, which also paints over changing
 * content and the paint of elements hidden whole outside their boxes in the image it stores). The page's scripts keep running:
 * switching them off (`Emulation.setScriptExecutionDisabled`) drops timers and animation-frame
 * callbacks that come due meanwhile, for good, and breaks the page afterwards.
 */

/** The attribute on the top-layer element that holds the mask boxes during a capture. */
export const MASK_LAYER_ATTRIBUTE = 'data-clear-a11y-mask-layer';

/** Most elements walked to find what to mask in one read; past it the shot is refused. */
export const SCREENSHOT_MASK_MAX_NODES = 200_000;

/** Time allowed for one frozen capture; past it the shot is refused and the page unfrozen. */
export const SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS = 10_000;

export interface FrozenCaptureRequest {
  /** The mask's mark (elements showing a value, closed shadow hosts, boxes over text). */
  attr: string;
  nonce: string;
  /** The mask colour (`#rgb` or `#rrggbb`). */
  color: string;
  /** Fields masked whole (`maskFieldSelector()`). */
  fieldSelector: string;
  /** Viewport coordinates, CSS px; the whole viewport without. */
  clip?: ScreenshotArea;
  scale: 'css' | 'device';
  maxBoxes: number;
  maxNodes: number;
  timeoutMs: number;
}

export interface FrozenCapture {
  /** The masked capture: the image that is stored. */
  png: Buffer;
  /** The same area with the masked content made transparent. */
  hidden: Buffer;
  /**
   * Two more captures with nothing hidden, taken only when `png` and `hidden` differ outside the
   * masked boxes and the areas to paint over: they show what changes by itself.
   */
  plains: Buffer[];
  /**
   * Paint of masked elements hidden whole that lies outside their boxes (shadows, outlines, list
   * markers), CSS px in viewport coordinates: painted over in the stored image.
   */
  fills: MaskRead;
  /** The captured part of the viewport, whole CSS pixels. */
  area: ScreenshotArea;
  /** Where the boxes were drawn. */
  drawn: MaskRead;
  /** The masked elements read before the first capture and after each capture, in order. */
  reads: MaskRead[];
}

/** Takes one masked capture on a frozen page. Throws when it can't. */
export type FrozenCapturer = (page: Page, request: FrozenCaptureRequest) => Promise<FrozenCapture>;

interface LayerArgs {
  mode: 'draw' | 'read' | 'hide' | 'unhide' | 'remove';
  attr: string;
  nonce: string;
  color: string;
  fieldSelector: string;
  layerAttr: string;
  maxBoxes: number;
  maxNodes: number;
}

type LayerResult =
  | { ok: true; rects: ([number, number, number, number] | null)[]; dpr: number }
  | { ok: false; reason: string };

/**
 * Runs in the isolated world.
 *
 * - `draw` finds every masked element (fields matching `fieldSelector`, through open shadow roots,
 *   and elements carrying the mark), pauses SVG animations, measures each element, and draws a box
 *   of the mask colour over each one that has a box, in a manual popover shown in the top layer
 *   (above modal dialogs and the page's own popovers). A hidden probe in the layer measures the
 *   layer's own origin and zoom, so the boxes land where the elements are. Every style is set
 *   inline with `!important`; the popover's `::backdrop`, `::before` and `::after`, which can't be
 *   styled inline, must draw nothing.
 * - `read` measures the same elements again, refusing when the set of masked elements changed.
 * - `hide` makes the masked content transparent, with inline `!important` styles and transitions
 *   off: the text of text inputs and text areas (their colour, fill, caret, shadow, stroke and
 *   decoration; drawn as discs instead in forced colors, which paint the text in a system
 *   colour whatever its fill), and every other masked element whole (`opacity: 0`). Each style is
 *   checked afterwards; an element whose text stays visible (an author `::selection` colour) is
 *   hidden whole, and one that can't be hidden refuses the shot.
 * - `unhide` puts the page's own inline styles back, with transitions still off until the styles
 *   have applied, so putting them back starts no transition. `remove` does that too, takes the
 *   layer away and resumes the SVG animations it paused.
 */
function maskLayer(a: LayerArgs): LayerResult {
  type Saved = [el: ElementCSSInlineStyle & Element, prop: string, value: string, priority: string];
  type State = {
    els?: Element[];
    layer?: HTMLElement;
    svgs?: SVGSVGElement[];
    saved?: Saved[];
    styled?: Set<Element & ElementCSSInlineStyle>;
    hadStyle?: Set<Element>;
  };
  const g = globalThis as unknown as Record<string, State | undefined>;
  const key = `__clearA11yMask${a.nonce}`;
  const st: State = g[key] ?? {};
  g[key] = st;
  const done: LayerResult = { ok: true, rects: [], dpr: 1 };
  const unhide = () => {
    const saved = st.saved;
    if (!saved) return;
    st.saved = undefined;
    const put = ([el, prop, value, priority]: Saved) => {
      if (value) el.style.setProperty(prop, value, priority);
      else el.style.removeProperty(prop);
    };
    // Everything but the transition switch first, then let it apply while transitions are off.
    for (let i = saved.length - 1; i >= 0; i--) {
      const entry = saved[i] as Saved;
      if (entry[1] !== 'transition-property') put(entry);
    }
    for (const el of st.styled ?? []) void getComputedStyle(el).opacity;
    for (let i = saved.length - 1; i >= 0; i--) {
      const entry = saved[i] as Saved;
      if (entry[1] === 'transition-property') put(entry);
    }
    for (const el of st.styled ?? []) {
      if (!st.hadStyle?.has(el) && el.style.length === 0) el.removeAttribute('style');
    }
    st.styled = undefined;
    st.hadStyle = undefined;
  };
  if (a.mode === 'unhide') {
    unhide();
    return done;
  }
  if (a.mode === 'remove') {
    unhide();
    const layer = st.layer;
    if (layer) {
      try {
        layer.hidePopover();
      } catch {
        // Not shown.
      }
      layer.remove();
    }
    for (const svg of st.svgs ?? []) {
      try {
        svg.unpauseAnimations();
      } catch {
        // Gone.
      }
    }
    delete g[key];
    return done;
  }
  if (a.mode === 'hide') {
    const els = st.els;
    if (!els) return { ok: false, reason: 'the masked elements were not found' };
    st.saved = [];
    st.styled = new Set();
    st.hadStyle = new Set();
    const saved = st.saved;
    const styled = st.styled;
    const hadStyle = st.hadStyle;
    type Styled = Element & ElementCSSInlineStyle;
    const textTypes = new Set(['', 'text', 'email', 'password', 'search', 'tel', 'url', 'number']);
    // Text types whose selection can be read; `email` and `number` can't tell.
    const selectable = new Set(['', 'text', 'password', 'search', 'tel', 'url']);
    const textHide: Record<string, string> = {
      color: 'transparent',
      '-webkit-text-fill-color': 'transparent',
      'caret-color': 'transparent',
      'text-shadow': 'none',
      '-webkit-text-stroke-color': 'transparent',
      'text-decoration-color': 'transparent',
      'text-emphasis-color': 'transparent',
      'transition-property': 'none',
    };
    const wholeHide: Record<string, string> = { opacity: '0', 'transition-property': 'none' };
    const apply = (el: Styled, styles: Record<string, string>) => {
      if (!styled.has(el)) {
        styled.add(el);
        if (el.hasAttribute('style')) hadStyle.add(el);
      }
      for (const [prop, value] of Object.entries(styles)) {
        saved.push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
        el.style.setProperty(prop, value, 'important');
      }
    };
    const clear = (c: string) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
    const textClear = (cs: CSSStyleDeclaration) =>
      clear(cs.webkitTextFillColor) &&
      cs.textShadow === 'none' &&
      (cs.webkitTextStrokeWidth === '0px' || clear(cs.webkitTextStrokeColor));
    const textFields: Styled[] = [];
    const selects: HTMLSelectElement[] = [];
    const whole: Styled[] = [];
    for (const el of els) {
      const styledEl = el as Element & Partial<ElementCSSInlineStyle>;
      if (!styledEl.style) return { ok: false, reason: 'a masked element has no style to hide it' };
      const target = styledEl as Styled;
      const marked = el.getAttribute(a.attr) === a.nonce;
      const cs = getComputedStyle(el);
      // Text shown through a background clipped to the text isn't hidden by its colour.
      const clipped = cs.backgroundClip.includes('text');
      const textField =
        !marked &&
        !clipped &&
        (el instanceof HTMLTextAreaElement ||
          (el instanceof HTMLInputElement && textTypes.has(el.type)));
      // A drop-down select shows one line of text; a list box and a customizable select show
      // options and other elements, each with its own style.
      const select =
        !marked &&
        !clipped &&
        el instanceof HTMLSelectElement &&
        !el.multiple &&
        el.size <= 1 &&
        cs.appearance !== 'base-select';
      if (textField) {
        apply(target, textHide);
        textFields.push(target);
      } else if (select) {
        apply(target, textHide);
        selects.push(el);
      } else {
        apply(target, wholeHide);
        whole.push(target);
      }
    }
    // Forced colors paint text in a system colour whatever its fill: draw it as discs there.
    const forcedColors = matchMedia('(forced-colors: active)').matches;
    for (const el of textFields) {
      const cs = getComputedStyle(el);
      if (forcedColors && cs.forcedColorAdjust !== 'none') {
        apply(el, { '-webkit-text-security': 'disc' });
        if (getComputedStyle(el).getPropertyValue('-webkit-text-security') !== 'disc') {
          apply(el, wholeHide);
          whole.push(el);
        }
        continue;
      }
      // An author `::selection` colour shows selected text; it matters only with a selection.
      const sel = getComputedStyle(el, '::selection');
      let noSelection = false;
      if (
        el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement && selectable.has(el.type))
      ) {
        const field = el as HTMLInputElement | HTMLTextAreaElement;
        noSelection = field.selectionStart === field.selectionEnd;
      }
      const hidden =
        textClear(cs) && (noSelection || (textClear(sel) && sel.textShadow === 'none'));
      if (!hidden) {
        apply(el, wholeHide);
        whole.push(el);
      }
    }
    for (const el of selects) {
      const target = el as unknown as Styled;
      const options = Array.from(el.options);
      const hidden =
        !(forcedColors && getComputedStyle(el).forcedColorAdjust !== 'none') &&
        textClear(getComputedStyle(el)) &&
        options.length <= a.maxBoxes &&
        options.every((o) => textClear(getComputedStyle(o)));
      if (!hidden) {
        apply(target, wholeHide);
        whole.push(target);
      }
    }
    // Elements in the top layer (open popovers, modal dialogs, full-screen elements) inside an
    // element hidden whole escape its opacity: hide them directly. The other elements inside are
    // kept for the paint they draw outside their parent's box.
    let walked = 0;
    const topLayer: Styled[] = [];
    const inside: Element[] = [];
    for (const el of whole) {
      const stack: Element[] = Array.from(el.children);
      if (el.shadowRoot) stack.push(...Array.from(el.shadowRoot.children));
      while (stack.length) {
        const d = stack.pop() as Element;
        if (++walked > a.maxNodes) {
          return { ok: false, reason: `the page has more than ${a.maxNodes} elements to check` };
        }
        if (d === st.layer) continue;
        let top = false;
        try {
          top = d.matches(':popover-open, :modal, :fullscreen');
        } catch {
          top = d.matches(':popover-open');
        }
        const ds = d as Element & Partial<ElementCSSInlineStyle>;
        if (top && ds.style) topLayer.push(ds as Styled);
        else inside.push(d);
        if (d.shadowRoot) stack.push(...Array.from(d.shadowRoot.children));
        stack.push(...Array.from(d.children));
      }
    }
    for (const el of topLayer) {
      apply(el, wholeHide);
      whole.push(el);
    }
    // Paint of an element hidden whole that lies outside its box (shadows, outline or focus ring,
    // list marker) goes too; those areas are painted over in the stored image instead of compared.
    const fills: [number, number, number, number][] = [];
    const px = (v: string) => {
      const n = Number.parseFloat(v);
      return Number.isFinite(n) ? n : 0;
    };
    const splitTop = (text: string, sep: string): string[] => {
      const out: string[] = [];
      let depth = 0;
      let cur = '';
      for (const ch of text) {
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        if (ch === sep && depth === 0) {
          if (cur.trim()) out.push(cur.trim());
          cur = '';
        } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    };
    const SAFETY = 2;
    // The shadows, outline or focus ring and list marker `el` draws, as rects: its paint that can
    // lie outside its box.
    const bands = (el: Element) => {
      if (!el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 && r.height <= 0) return;
      const cs = getComputedStyle(el);
      if (cs.boxShadow !== 'none') {
        for (const shadow of splitTop(cs.boxShadow, ',')) {
          const tokens = splitTop(shadow, ' ');
          if (tokens.includes('inset')) continue;
          const lengths = tokens.filter((t) => t.endsWith('px')).map(px);
          const [x = 0, y = 0, blur = 0, spread = 0] = lengths;
          const grow = Math.max(0, spread) + Math.max(0, blur) + SAFETY;
          fills.push([
            r.left + x - grow,
            r.top + y - grow,
            r.right + x + grow,
            r.bottom + y + grow,
          ]);
        }
      }
      if (cs.outlineStyle !== 'none') {
        const grow =
          Math.max(0, px(cs.outlineWidth) + px(cs.outlineOffset)) +
          SAFETY +
          (cs.outlineStyle === 'auto' ? 3 : 0);
        fills.push([r.left - grow, r.top - grow, r.right + grow, r.bottom + grow]);
      }
      if (cs.display.includes('list-item')) {
        const band = Math.max(40, 3 * px(cs.fontSize)) + SAFETY;
        if (cs.writingMode.startsWith('horizontal')) {
          if (cs.direction === 'rtl') fills.push([r.right, r.top, r.right + band, r.bottom]);
          else fills.push([r.left - band, r.top, r.left, r.bottom]);
        } else {
          fills.push([r.left, r.top - band, r.right, r.top]);
          fills.push([r.left, r.bottom, r.right, r.bottom + band]);
        }
      }
    };
    for (const el of whole) {
      if (getComputedStyle(el).opacity !== '0') {
        return { ok: false, reason: "a masked element can't be hidden to compare the captures" };
      }
      bands(el);
    }
    // A focused link's focus ring or a badge's shadow inside an element hidden whole goes too.
    for (const el of inside) bands(el);
    return { ok: true, rects: fills, dpr: window.devicePixelRatio };
  }
  const svgs: SVGSVGElement[] = [];
  const collect = (): Element[] | null => {
    const found: Element[] = [];
    const stack: Element[] = [document.documentElement];
    let seen = 0;
    while (stack.length) {
      const el = stack.pop() as Element;
      if (++seen > a.maxNodes) return null;
      if (el === st.layer) continue;
      if (el.getAttribute(a.attr) === a.nonce || el.matches(a.fieldSelector)) found.push(el);
      if (el instanceof SVGSVGElement && !el.ownerSVGElement) svgs.push(el);
      if (el.shadowRoot) stack.push(...Array.from(el.shadowRoot.children));
      stack.push(...Array.from(el.children));
    }
    return found;
  };
  const rectOf = (el: Element): [number, number, number, number] | null => {
    if (!el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom];
  };
  const els = collect();
  if (!els) return { ok: false, reason: `the page has more than ${a.maxNodes} elements to check` };
  if (els.length > a.maxBoxes) {
    return { ok: false, reason: `the page has more than ${a.maxBoxes} masked boxes to check` };
  }
  if (a.mode === 'read') {
    const prev = st.els ?? [];
    if (els.length !== prev.length || els.some((e, i) => e !== prev[i])) {
      return { ok: false, reason: 'the masked elements changed while the shot was taken' };
    }
    return { ok: true, rects: prev.map(rectOf), dpr: window.devicePixelRatio };
  }
  st.els = els;
  // SMIL animations run on their own clock, which the paused animation timeline doesn't stop.
  st.svgs = [];
  for (const svg of svgs) {
    if (svg.animationsPaused()) continue;
    svg.pauseAnimations();
    st.svgs.push(svg);
  }
  const rects = els.map(rectOf);
  const important = (el: HTMLElement, styles: Record<string, string>) => {
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v, 'important');
  };
  const shared: Record<string, string> = {
    margin: '0px',
    padding: '0px',
    border: '0px none',
    'border-radius': '0px',
    'box-shadow': 'none',
    outline: 'none',
    opacity: '1',
    visibility: 'visible',
    transform: 'none',
    translate: 'none',
    rotate: 'none',
    scale: 'none',
    filter: 'none',
    'backdrop-filter': 'none',
    '-webkit-box-reflect': 'none',
    'clip-path': 'none',
    mask: 'none',
    '-webkit-mask': 'none',
    'mix-blend-mode': 'normal',
    'content-visibility': 'visible',
    contain: 'none',
    'pointer-events': 'none',
    // Our own boxes stay the mask colour in forced colors; page elements are never touched.
    'forced-color-adjust': 'none',
    'min-width': '0px',
    'min-height': '0px',
    'max-width': 'none',
    'max-height': 'none',
    zoom: '1',
    transition: 'none',
    animation: 'none',
  };
  const layer = document.createElement('div');
  layer.setAttribute(a.layerAttr, '');
  layer.setAttribute('popover', 'manual');
  important(layer, {
    ...shared,
    position: 'fixed',
    display: 'block',
    inset: 'auto',
    left: '0px',
    top: '0px',
    width: '0px',
    height: '0px',
    overflow: 'visible',
    background: 'transparent',
  });
  document.documentElement.appendChild(layer);
  st.layer = layer;
  try {
    layer.showPopover();
  } catch {
    return { ok: false, reason: 'the mask layer could not be shown' };
  }
  // A popover's `::backdrop` lies in the top layer under our boxes; with a backdrop filter it
  // draws the page again there, filtered (offset, for one). Its pseudo-elements and the layer's
  // `::before` and `::after` can't be styled inline, so they must draw nothing.
  const clear = (c: string) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
  const bd = getComputedStyle(layer, '::backdrop');
  if (
    bd.backdropFilter !== 'none' ||
    bd.filter !== 'none' ||
    bd.backgroundImage !== 'none' ||
    !clear(bd.backgroundColor) ||
    bd.maskImage !== 'none' ||
    bd.webkitMaskImage !== 'none' ||
    bd.opacity !== '1' ||
    bd.clipPath !== 'none'
  ) {
    return { ok: false, reason: "page CSS styles the mask layer's backdrop" };
  }
  for (const pseudo of ['::before', '::after']) {
    const content = getComputedStyle(layer, pseudo).content;
    if (content !== 'none' && content !== 'normal') {
      return { ok: false, reason: `page CSS gives the mask layer a ${pseudo} pseudo-element` };
    }
  }
  const probe = document.createElement('div');
  important(probe, {
    ...shared,
    position: 'absolute',
    display: 'block',
    'box-sizing': 'border-box',
    left: '0px',
    top: '0px',
    width: '1000px',
    height: '1000px',
    visibility: 'hidden',
    background: 'transparent',
  });
  layer.appendChild(probe);
  const p = probe.getBoundingClientRect();
  probe.remove();
  const kx = p.width / 1000;
  const ky = p.height / 1000;
  if (!(kx > 0) || !(ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky)) {
    return { ok: false, reason: 'the mask layer has no size' };
  }
  for (const r of rects) {
    if (!r || r[2] - r[0] <= 0 || r[3] - r[1] <= 0) continue;
    const box = document.createElement('div');
    important(box, {
      ...shared,
      position: 'absolute',
      display: 'block',
      'box-sizing': 'border-box',
      left: `${(r[0] - p.left) / kx}px`,
      top: `${(r[1] - p.top) / ky}px`,
      width: `${(r[2] - r[0]) / kx}px`,
      height: `${(r[3] - r[1]) / ky}px`,
      background: a.color,
    });
    layer.appendChild(box);
  }
  return { ok: true, rects, dpr: window.devicePixelRatio };
}

const LAYER_SOURCE = String(maskLayer);

/**
 * Longest wait for a running view transition to finish before the capture. A cross-document
 * transition in headless Chromium stays active for about 4 seconds whatever its duration.
 */
export const MASK_VIEW_TRANSITION_WAIT_MS = 4_500;

/**
 * Runs in the isolated world. Whether a view transition runs on the page: while one does, the
 * browser draws snapshots of the old page (`::view-transition-old`) above it, or above the element
 * a scoped transition runs on, fields and values included, which hiding the masked elements
 * doesn't change. Checked: `document.activeViewTransition`; walking every element through open
 * shadow roots (at most `maxNodes`), each element's `activeViewTransition`; and, in the document
 * and in each open shadow root, `:active-view-transition` and any running animation of a
 * `::view-transition-*` pseudo-element. With `waitMs`, a running transition is waited for (its
 * `finished`, then polling) for at most that long, then checked again. `unknown` when the browser
 * can start a kind of transition (on the document, or on elements) but doesn't have the
 * `activeViewTransition` property that says whether one of that kind runs (the selector and the
 * animations are extra signs only: neither proves that no transition runs), or the page has more
 * elements than the walk may visit. Closed shadow roots can't be seen from here: their hosts are
 * masked whole.
 */
async function viewTransitionState(
  waitMs: number,
  maxNodes: number,
): Promise<{ active: boolean; unknown: boolean }> {
  type Vt = { finished: Promise<unknown> };
  type WithVt = { activeViewTransition?: Vt | null; startViewTransition?: unknown };
  const doc = document as Document & WithVt;
  const proto = Element.prototype as Element & WithVt;
  const running: Vt[] = [];
  const check = (): 'none' | 'active' | 'unknown' => {
    running.length = 0;
    if (doc.activeViewTransition) running.push(doc.activeViewTransition);
    let selector = true;
    const matchIn = (root: Document | ShadowRoot): boolean => {
      if (!selector) return false;
      try {
        return root.querySelector(':active-view-transition') !== null;
      } catch {
        selector = false;
        return false;
      }
    };
    // A running animation on a view-transition pseudo-element: its snapshot is on screen.
    const animatesIn = (root: Document | ShadowRoot): boolean => {
      try {
        return root.getAnimations().some((animation) => {
          const effect = animation.effect as KeyframeEffect | null;
          const pseudo = effect?.pseudoElement ?? '';
          return (
            pseudo.startsWith('::view-transition') &&
            animation.playState !== 'finished' &&
            animation.playState !== 'idle'
          );
        });
      } catch {
        return false;
      }
    };
    let found = matchIn(doc) || animatesIn(doc);
    const stack: Element[] = [document.documentElement];
    let seen = 0;
    while (stack.length) {
      const el = stack.pop() as Element & WithVt;
      if (++seen > maxNodes) return 'unknown';
      if (el.activeViewTransition) running.push(el.activeViewTransition);
      const root = el.shadowRoot;
      if (root) {
        if (matchIn(root) || animatesIn(root)) found = true;
        stack.push(...Array.from(root.children));
      }
      stack.push(...Array.from(el.children));
    }
    if (running.length > 0 || found) return 'active';
    // Only the property can say that no transition runs: a selector that parses may still not
    // match in a given version, and a transition's animations may not have started yet.
    const docKnows = doc.activeViewTransition !== undefined;
    const elementKnows = 'activeViewTransition' in proto;
    const docCan = typeof doc.startViewTransition === 'function';
    const elementCan = typeof proto.startViewTransition === 'function';
    return (docKnows || !docCan) && (elementKnows || !elementCan) ? 'none' : 'unknown';
  };
  let state = check();
  if (state === 'active' && waitMs > 0) {
    const until = Date.now() + waitMs;
    const timeout = new Promise((resolve) => setTimeout(resolve, waitMs));
    await Promise.race([
      Promise.all(running.map((vt) => vt.finished.catch(() => undefined))),
      timeout,
    ]);
    while (check() === 'active' && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    state = check();
  }
  return { active: state !== 'none', unknown: state === 'unknown' };
}

const VIEW_TRANSITION_SOURCE = String(viewTransitionState);

/**
 * A frozen capture whose clean-up (putting styles back, removing the layer, unfreezing) failed
 * or timed out: the page may still be frozen or hidden, and isn't used for screenshots again.
 */
export class MaskCleanupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MaskCleanupError';
  }
}

/** True when `p` settles without an error within `ms`: for clean-up that must not hang. */
async function tidied(p: Promise<unknown>, ms = 2_000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The capture running on each page, if any. Captures on one page wait for each other, so they
 * never overlap and one capture's clean-up can't unfreeze the page under the next.
 */
const pageLocks = new WeakMap<Page, Promise<void>>();

/** The default `FrozenCapturer`, over CDP. */
export const captureFrozen: FrozenCapturer = async (page, req) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`the masked capture took over ${req.timeoutMs} ms`)),
      req.timeoutMs,
    );
  });
  expired.catch(() => undefined);
  const step = <T>(p: Promise<T>): Promise<T> => Promise.race([p, expired]);
  const previous = pageLocks.get(page) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const mine = new Promise<void>((resolve) => {
    release = resolve;
  });
  const lock = previous.then(() => mine);
  pageLocks.set(page, lock);
  try {
    await step(previous);
    return await frozenShot(page, req, step);
  } finally {
    if (timer) clearTimeout(timer);
    release();
    if (pageLocks.get(page) === lock) pageLocks.delete(page);
  }
};

async function frozenShot(
  page: Page,
  req: FrozenCaptureRequest,
  step: <T>(p: Promise<T>) => Promise<T>,
): Promise<FrozenCapture> {
  const opening = page.context().newCDPSession(page);
  let cdp: CDPSession;
  try {
    cdp = await step(opening);
  } catch (err) {
    // Timed out: close the session once it opens.
    void opening.then((late) => late.detach()).catch(() => undefined);
    throw err;
  }
  let contextId: number | undefined;
  let restoreRate: number | undefined;
  const layer = async (mode: LayerArgs['mode']) => {
    const args: LayerArgs = {
      mode,
      attr: req.attr,
      nonce: req.nonce,
      color: req.color,
      fieldSelector: req.fieldSelector,
      layerAttr: MASK_LAYER_ATTRIBUTE,
      maxBoxes: req.maxBoxes,
      maxNodes: req.maxNodes,
    };
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression: `(${LAYER_SOURCE})(${JSON.stringify(args)})`,
      contextId,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`the mask layer failed: ${exceptionDetails.text}`);
    const value = result.value as LayerResult | undefined;
    if (!value || !value.ok) throw new Error(value?.reason ?? 'the mask layer gave no result');
    return value;
  };
  const viewTransition = async (waitMs: number) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression: `(${VIEW_TRANSITION_SOURCE})(${waitMs}, ${req.maxNodes})`,
      contextId,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails)
      throw new Error(`the view transition check failed: ${exceptionDetails.text}`);
    const value = result.value as { active: boolean; unknown: boolean } | undefined;
    if (!value || value.active) {
      throw new Error(
        value?.unknown
          ? "it can't be told whether a view transition runs, and its snapshots of the old page can't be masked"
          : "a view transition runs on the page, and its snapshots of the old page can't be masked",
      );
    }
  };
  const shoot = async (): Promise<FrozenCapture> => {
    const { frameTree } = await step(cdp.send('Page.getFrameTree'));
    const world = await step(
      cdp.send('Page.createIsolatedWorld', {
        frameId: frameTree.frame.id,
        worldName: 'clear-a11y-mask',
        grantUniveralAccess: false,
      }),
    );
    contextId = world.executionContextId;
    // Before freezing (the freeze would hold a transition on screen): wait for one that runs.
    await step(viewTransition(MASK_VIEW_TRANSITION_WAIT_MS));
    await step(cdp.send('Animation.enable'));
    const { playbackRate } = await step(cdp.send('Animation.getPlaybackRate'));
    if (playbackRate !== 0) {
      // Set first, so the finally puts the rate back even if this call fails half way.
      restoreRate = playbackRate;
      await step(cdp.send('Animation.setPlaybackRate', { playbackRate: 0 }));
    }
    const drawn = await step(layer('draw'));
    const reads: MaskRead[] = [];
    const read = async () => {
      reads.push((await step(layer('read'))).rects);
    };
    await read();
    const metrics = await step(cdp.send('Page.getLayoutMetrics'));
    const vv = metrics.cssVisualViewport;
    const viewport = page.viewportSize() ?? {
      width: metrics.cssLayoutViewport.clientWidth,
      height: metrics.cssLayoutViewport.clientHeight,
    };
    const area = capturedArea(req.clip, viewport);
    if (!area) throw new Error('the captured area is empty');
    const dpr = drawn.dpr > 0 && Number.isFinite(drawn.dpr) ? drawn.dpr : 1;
    const zoom = vv.scale > 0 ? vv.scale : 1;
    const capture = async (): Promise<Buffer> => {
      const shot = await step(
        cdp.send('Page.captureScreenshot', {
          format: 'png',
          clip: {
            x: vv.pageX + area.x,
            y: vv.pageY + area.y,
            width: area.width,
            height: area.height,
            // `clip.scale` multiplies CSS pixels: dpr gives device pixels, as Playwright's
            // screenshot does; 1 gives CSS pixels. The pixel check reads the scale back from
            // the image size, so its boxes map either way.
            scale: req.scale === 'css' ? zoom : zoom * dpr,
          },
          captureBeyondViewport: false,
          fromSurface: true,
        }),
      );
      return Buffer.from(shot.data, 'base64');
    };
    // A transition that started since: refuse rather than capture its snapshots.
    await step(viewTransition(0));
    const png = await capture();
    await step(viewTransition(0));
    await read();
    const fills = (await step(layer('hide'))).rects;
    const hidden = await capture();
    await read();
    await step(layer('unhide'));
    const plains: Buffer[] = [];
    const first = checkMaskedDifference(
      png,
      hidden,
      [],
      area,
      readBoxes(...reads),
      readBoxes(fills),
      req.color,
    );
    if (!first.ok && first.retry) {
      for (let k = 0; k < 2; k++) {
        plains.push(await capture());
        await read();
      }
    }
    return { png, hidden, plains, fills, area, drawn: drawn.rects, reads };
  };
  let result: FrozenCapture | undefined;
  let failure: unknown;
  try {
    result = await shoot();
  } catch (err) {
    failure = err ?? new Error('the masked capture failed');
  }
  let clean = true;
  const tidy = async (p: Promise<unknown>) => {
    if (!(await tidied(p))) clean = false;
  };
  if (contextId !== undefined) await tidy(layer('remove'));
  if (restoreRate !== undefined) {
    await tidy(cdp.send('Animation.setPlaybackRate', { playbackRate: restoreRate }));
    await tidy(cdp.send('Animation.disable'));
  }
  await tidy(cdp.detach());
  // Takes the place of the result or an earlier error: the page may still be frozen or hidden.
  if (!clean) throw new MaskCleanupError('the masked capture could not clean up the page');
  if (failure !== undefined || !result) throw failure;
  return result;
}
