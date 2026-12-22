import { contrastRatio, parseColor, type Finding } from '@clear-a11y/core';
import { requiredRatio } from './popup-questions.js';

const CONTRAST = 'static/color-contrast';

/**
 * axe's reasons for a contrast question that text scrolled out of view gets: axe reads what is
 * drawn at the text's position, and out of view the browser reports nothing there (or the
 * scrolling box itself).
 */
const OUT_OF_VIEW_REASONS = new Set(['bgOverlap', 'elmPartiallyObscured', 'outsideViewport']);

/** Most contrast questions read this way per page. */
const MAX_TEXTS = 20;

const reasonOf = (f: Finding): unknown => f.evidence.data?.['axeReason'];

/** What the page draws for one text element once it is scrolled into view, read in the page. */
export interface ScrolledTextRead {
  /** The text's computed colour (its `-webkit-text-fill-color` when the page sets one). */
  color: string;
  fontSizePx: number;
  fontWeight: number;
  /**
   * The solid colour behind the text: the first background in what the browser draws under each
   * line of it. Empty when it can't be known (see `unknown`).
   */
  background: string;
  /**
   * Why `background` is empty: something else is drawn over the text, a background image,
   * gradient or translucent colour, an effect that changes colours (opacity, filter, blending,
   * text shadow or stroke), a dark default canvas, or the text could not be brought into view.
   */
  unknown?: 'covered' | 'not-solid' | 'effects' | 'dark-canvas' | 'not-in-view';
}

/**
 * Selectors of axe's contrast questions that text out of view may cause: `needs-review`
 * `static/color-contrast` results whose reason is an overlap, a partly hidden element or the
 * viewport. Whether the text really is out of view is checked in the page. Targets in shadow roots
 * or frames are left alone.
 */
export function scrolledContrastSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === CONTRAST &&
            f.tier === 'needs-review' &&
            OUT_OF_VIEW_REASONS.has(String(reasonOf(f))) &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ].slice(0, MAX_TEXTS);
}

/**
 * Pure: the contrast of the text against the solid colour behind it, or undefined when that
 * colour isn't known. A translucent text colour is blended over the background.
 */
export function scrolledTextContrast(read: ScrolledTextRead): number | undefined {
  if (read.unknown || !read.background) return undefined;
  const bg = parseColor(read.background);
  const fg = parseColor(read.color);
  if (!bg || bg.a !== 1 || !fg) return undefined;
  const mix = (f: number, b: number) => f * fg.a + b * (1 - fg.a);
  return contrastRatio({ r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b) }, bg);
}

/**
 * Settles axe's contrast questions about text that starts out of view, in a box that scrolls
 * sideways or below the window (the GDS "wide page" test, a wide table in its own scrolling
 * region). The text is scrolled into view and measured from what the browser draws under it:
 * text with at least 4.5:1 (3:1 for large text) is dropped; text under the threshold keeps the
 * question, with the measurement in `evidence.data.scrolledText`. Text in view (`reads` has no
 * entry for it), text something is drawn over, and text on an image, gradient or translucent
 * colour keep the question as it was.
 */
export function settleScrolledContrast(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, ScrolledTextRead | null>,
): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) {
    const read = reads.get(f.target.selector);
    if (
      !read ||
      f.ruleId !== CONTRAST ||
      f.tier !== 'needs-review' ||
      !OUT_OF_VIEW_REASONS.has(String(reasonOf(f)))
    ) {
      out.push(f);
      continue;
    }
    const ratio = scrolledTextContrast(read);
    if (ratio === undefined) {
      out.push(f);
      continue;
    }
    const required = requiredRatio(read.fontSizePx, read.fontWeight);
    if (ratio >= required) continue;
    out.push({
      ...f,
      evidence: {
        ...f.evidence,
        data: {
          ...f.evidence.data,
          scrolledText: {
            ratio: Math.round(ratio * 100) / 100,
            required,
            color: read.color,
            background: read.background,
          },
        },
      },
    });
  }
  return out;
}

/**
 * Runs in the page: for each selector naming a text element that lies outside the visible area
 * (the window, or a scrolling ancestor's box), scrolls it into view, reads its colour and size
 * and the solid colour the browser draws under each line of its text (see `ScrolledTextRead`),
 * then puts every scroll position back. Null for text already in view, and for anything that
 * can't be read. Self-contained (serialized into the page); needs the page helpers.
 */
export function collectScrolledTexts(selectors: readonly string[]): Array<ScrolledTextRead | null> {
  const h = window.__clearA11y;
  const instant = 'instant' as ScrollBehavior;
  const transparent = (c: string) => {
    const t = c.split(' ').join('');
    return t === 'transparent' || (t.startsWith('rgba(') && t.endsWith(',0)'));
  };
  const opaque = (c: string) => c.startsWith('rgb(') || c.startsWith('#');
  const visibleArea = (el: Element) => {
    let left = 0;
    let top = 0;
    let right = window.innerWidth;
    let bottom = window.innerHeight;
    for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const b = n.getBoundingClientRect();
      left = Math.max(left, b.left + n.clientLeft);
      top = Math.max(top, b.top + n.clientTop);
      right = Math.min(right, b.left + n.clientLeft + n.clientWidth);
      bottom = Math.min(bottom, b.top + n.clientTop + n.clientHeight);
    }
    return { left, top, right, bottom };
  };
  const inView = (el: Element) => {
    const r = el.getBoundingClientRect();
    const a = visibleArea(el);
    return (
      r.left >= a.left - 0.5 &&
      r.top >= a.top - 0.5 &&
      r.right <= a.right + 0.5 &&
      r.bottom <= a.bottom + 0.5
    );
  };
  // Boxes that let clicks through are not in elementsFromPoint: a fade drawn over the edge of a
  // scrolling table is one. Any such painted box lying across the text makes it unknown.
  const passThrough = Array.from(document.querySelectorAll('body *'))
    .slice(0, 5000)
    .filter((n) => {
      const cs = getComputedStyle(n);
      return (
        cs.pointerEvents === 'none' &&
        cs.display !== 'none' &&
        cs.visibility === 'visible' &&
        (!transparent(cs.backgroundColor) || cs.backgroundImage !== 'none')
      );
    });
  const crosses = (n: Element, line: DOMRect) => {
    const r = n.getBoundingClientRect();
    return (
      Math.min(r.right, line.right) - Math.max(r.left, line.left) > 0.5 &&
      Math.min(r.bottom, line.bottom) - Math.max(r.top, line.top) > 0.5
    );
  };
  const pseudoPaints = (n: Element) =>
    ['::before', '::after'].some((p) => {
      const ps = getComputedStyle(n, p);
      return (
        ps.content !== 'none' &&
        ps.content !== 'normal' &&
        (!transparent(ps.backgroundColor) || ps.backgroundImage !== 'none')
      );
    });
  const effects = (cs: CSSStyleDeclaration) =>
    Number(cs.opacity) !== 1 ||
    cs.filter !== 'none' ||
    cs.mixBlendMode !== 'normal' ||
    (cs.getPropertyValue('backdrop-filter') || 'none') !== 'none';

  const readText = (el: Element): ScrolledTextRead => {
    const cs = getComputedStyle(el);
    const fill = cs.getPropertyValue('-webkit-text-fill-color');
    const read: ScrolledTextRead = {
      color: fill && fill !== cs.color ? fill : cs.color,
      fontSizePx: parseFloat(cs.fontSize),
      fontWeight: parseFloat(cs.fontWeight),
      background: '',
    };
    if (!inView(el)) return { ...read, unknown: 'not-in-view' };
    if (
      cs.textShadow !== 'none' ||
      parseFloat(cs.getPropertyValue('-webkit-text-stroke-width') || '0') > 0
    )
      return { ...read, unknown: 'effects' };
    // A point in the middle of each line of the element's own text (at most 6).
    const lines: DOMRect[] = [];
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      lines.push(...Array.from(range.getClientRects()).filter((r) => r.width >= 1));
    }
    if (!lines.length) lines.push(el.getBoundingClientRect());
    let background = '';
    for (const line of lines.slice(0, 6)) {
      if (passThrough.some((n) => !n.contains(el) && !el.contains(n) && crosses(n, line)))
        return { ...read, unknown: 'covered' };
      const stack = document.elementsFromPoint(
        line.left + line.width / 2,
        line.top + line.height / 2,
      );
      if (stack[0] !== el) return { ...read, unknown: 'covered' };
      let here = '';
      for (const n of stack) {
        const ncs = getComputedStyle(n);
        if (effects(ncs)) return { ...read, unknown: 'effects' };
        if (ncs.backgroundImage !== 'none' || pseudoPaints(n))
          return { ...read, unknown: 'not-solid' };
        if (transparent(ncs.backgroundColor)) continue;
        if (!opaque(ncs.backgroundColor)) return { ...read, unknown: 'not-solid' };
        here = ncs.backgroundColor;
        break;
      }
      if (!here) {
        // Nothing drawn behind: the canvas, which takes the root's or the body's background.
        const root = getComputedStyle(document.documentElement);
        const body = document.body ? getComputedStyle(document.body) : root;
        const canvas = !transparent(root.backgroundColor)
          ? root.backgroundColor
          : body.backgroundColor;
        if (!transparent(canvas)) {
          if (!opaque(canvas)) return { ...read, unknown: 'not-solid' };
          here = canvas;
        } else if (root.colorScheme.includes('dark')) {
          return { ...read, unknown: 'dark-canvas' };
        } else {
          here = 'rgb(255, 255, 255)';
        }
      }
      if (background && here !== background) return { ...read, unknown: 'not-solid' };
      background = here;
    }
    return { ...read, background };
  };

  return selectors.map((sel): ScrolledTextRead | null => {
    const el = h ? h.query(sel) : null;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1 || inView(el)) return null;
    const saved: Array<[Element, number, number]> = [];
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (
        n.scrollLeft ||
        n.scrollTop ||
        n.scrollWidth > n.clientWidth ||
        n.scrollHeight > n.clientHeight
      )
        saved.push([n, n.scrollLeft, n.scrollTop]);
    }
    const sx = window.scrollX;
    const sy = window.scrollY;
    try {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: instant });
      return readText(el);
    } catch {
      return null;
    } finally {
      for (const [n, left, top] of saved.reverse()) n.scrollTo({ left, top, behavior: instant });
      window.scrollTo({ left: sx, top: sy, behavior: instant });
    }
  });
}
