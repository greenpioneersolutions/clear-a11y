import { contrastRatio, parseColor, type Finding, type Rgba } from '@clear-a11y/core';
import { requiredRatio } from './popup-questions.js';

const CONTRAST = 'static/color-contrast';

/**
 * axe's reasons for a contrast question about SVG text it can't measure: the text sits inside an
 * image node (the `<svg>`), its background is an image, something overlaps it, or it is one
 * character long (axe can't tell a digit from an icon). Other reasons (icon-font characters,
 * pseudo-elements) stay with a person.
 */
const SVG_REASONS = new Set(['imgNode', 'shortTextContent', 'bgOverlap', 'bgImage']);

const reasonOf = (f: Finding): unknown => f.evidence.data?.['axeReason'];

/** What the page draws for one SVG `<text>`, `<tspan>` or `<textPath>`, read in the page. */
export interface SvgTextRead {
  /** The computed `fill` of the text (a colour, or `url(...)` for a gradient or pattern). */
  fill: string;
  fillOpacity: number;
  /** The text has a visible stroke, which changes how its glyphs look. */
  stroke: boolean;
  /** Font size as drawn on screen, after the SVG's scaling. */
  fontSizePx: number;
  fontWeight: number;
  /**
   * From the text up to the root, and from the background shape up to the SVG, nothing is
   * translucent (`opacity`), filtered, blended or masked.
   */
  plain: boolean;
  /**
   * The solid colour drawn behind the text: the fill of the last unrotated `<rect>` behind it
   * that covers its whole box, or the background of the SVG's container. Empty when it can't be
   * known: another shape or image lies across the text, something is drawn over it, the
   * background is a gradient, pattern or image, or it is translucent.
   */
  background: string;
  /** Why `background` is empty, for the evidence. */
  unknown?: 'overlap' | 'covered' | 'not-solid' | 'dark-canvas';
}

/** Pure: the solid, opaque colour `css` paints, or undefined (gradient, pattern, translucent). */
function solid(css: string): Rgba | undefined {
  const c = parseColor(css);
  return c && c.a === 1 ? c : undefined;
}

/**
 * Pure: the contrast of SVG text against the solid colour behind it, measured from computed
 * styles, or undefined when it can't be known: no solid background, a gradient or pattern fill,
 * a stroke on the text, or translucency anywhere on the way.
 */
export function svgTextContrast(read: SvgTextRead): number | undefined {
  if (!read.plain || read.stroke || !read.background) return undefined;
  const bg = solid(read.background);
  const fg = parseColor(read.fill);
  if (!bg || !fg) return undefined;
  const alpha = Math.max(0, Math.min(1, fg.a * read.fillOpacity));
  const mix = (f: number, b: number) => f * alpha + b * (1 - alpha);
  return contrastRatio({ r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b) }, bg);
}

/** Selectors of axe's contrast questions that SVG text may answer (not in shadow roots). */
export function svgTextQuestionSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === CONTRAST &&
            f.tier === 'needs-review' &&
            SVG_REASONS.has(String(reasonOf(f))) &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ];
}

/**
 * Settles axe's contrast questions about SVG text (#188). axe can't measure text inside an
 * `<svg>`: it treats the SVG as an image behind the text. When the text has a solid fill and a
 * solid colour is drawn behind its whole box (an unrotated `<rect>`, or the SVG's container), with
 * no other shape across it and nothing translucent, the contrast is measured here. Text that
 * meets 1.4.3 (4.5:1, or 3:1 for large text as drawn) is dropped. Text under the threshold keeps
 * the question, with the measurement in `evidence.data.svgText`. Text whose background can't be
 * known keeps the question as it was. Questions about elements that aren't SVG text are kept.
 */
export function settleSvgTextQuestions(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, SvgTextRead | null>,
): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) {
    const read = reads.get(f.target.selector);
    if (
      !read ||
      f.ruleId !== CONTRAST ||
      f.tier !== 'needs-review' ||
      !SVG_REASONS.has(String(reasonOf(f)))
    ) {
      out.push(f);
      continue;
    }
    const ratio = svgTextContrast(read);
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
          svgText: {
            ratio: Math.round(ratio * 100) / 100,
            required,
            fill: read.fill,
            background: read.background,
          },
        },
      },
    });
  }
  return out;
}

/**
 * Runs in the page: for each selector that names one SVG `<text>`, `<tspan>` or `<textPath>`,
 * its fill, size as drawn, and the solid colour behind it (see `SvgTextRead`); null for anything
 * else. Self-contained (serialized into the page); needs the page helpers.
 */
export function collectSvgTexts(selectors: readonly string[]): Array<SvgTextRead | null> {
  const h = window.__clearA11y;
  const TEXT = new Set(['text', 'tspan', 'textPath']);
  const SHAPES =
    'rect, circle, ellipse, path, line, polyline, polygon, text, image, foreignObject, use';
  const HIDDEN_PARTS =
    'defs, clipPath, mask, pattern, marker, symbol, linearGradient, radialGradient';
  const transparent = (c: string) => {
    const t = c.split(' ').join('');
    return (
      t === '' ||
      t === 'none' ||
      t === 'transparent' ||
      (t.startsWith('rgba(') && t.endsWith(',0)')) ||
      t.endsWith('/0)')
    );
  };
  const plainBox = (cs: CSSStyleDeclaration) =>
    Number(cs.opacity) === 1 &&
    cs.filter === 'none' &&
    cs.mixBlendMode === 'normal' &&
    (cs.maskImage === '' || cs.maskImage === 'none');
  /** Nothing from `from` up to `to` (inclusive; the root when null) is translucent or filtered. */
  const plainUpTo = (from: Element, to: Element | null) => {
    for (let n: Element | null = from; n; n = n.parentElement) {
      if (!plainBox(getComputedStyle(n))) return false;
      if (n === to) break;
    }
    return true;
  };
  const overlaps = (a: DOMRect, b: DOMRect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const scaleOf = (el: SVGGraphicsElement) => {
    const m = el.getScreenCTM();
    return m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
  };

  return selectors.map((sel): SvgTextRead | null => {
    const el = h ? h.query(sel) : null;
    if (!(el instanceof SVGGraphicsElement) || !TEXT.has(el.localName)) return null;
    let svg: SVGSVGElement | null = el.ownerSVGElement;
    while (svg?.ownerSVGElement) svg = svg.ownerSVGElement;
    if (!svg) return null;
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return null;
    const cs = getComputedStyle(el);
    const read: SvgTextRead = {
      fill: cs.fill,
      fillOpacity: Number(cs.fillOpacity || '1'),
      stroke: !transparent(cs.stroke) && parseFloat(cs.strokeWidth) > 0,
      fontSizePx: parseFloat(cs.fontSize) * scaleOf(el),
      fontWeight: parseFloat(cs.fontWeight),
      plain: plainUpTo(el, null),
      background: '',
    };

    // HTML drawn over the text (a positioned overlay) hides what is behind it.
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight) {
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== svg && !svg.contains(top)) return { ...read, unknown: 'covered' };
    }

    // Shapes in the SVG that lie across the text box, in painting (document) order.
    let background = '';
    let behind = false;
    for (const s of Array.from(svg.querySelectorAll(SHAPES)).slice(0, 2000)) {
      if (s === el || s.contains(el) || el.contains(s) || s.closest(HIDDEN_PARTS)) continue;
      const scs = getComputedStyle(s);
      if (scs.display === 'none' || scs.visibility !== 'visible') continue;
      const painted =
        s.localName === 'image' ||
        s.localName === 'foreignObject' ||
        s.localName === 'use' ||
        !transparent(scs.fill) ||
        (!transparent(scs.stroke) && parseFloat(scs.strokeWidth) > 0);
      if (!painted) continue;
      const r = s.getBoundingClientRect();
      if (!overlaps(r, box)) continue;
      // Drawn after the text: on top of it.
      if (!(s.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))
        return { ...read, unknown: 'covered' };
      // A solid, unrotated rect behind the text that covers its whole box (inside its rounded
      // corners and its stroke).
      const graphic = s instanceof SVGGraphicsElement ? s : null;
      const m = graphic ? graphic.getScreenCTM() : null;
      const inset =
        Math.max(
          parseFloat(scs.getPropertyValue('rx')) || 0,
          parseFloat(scs.getPropertyValue('ry')) || 0,
          transparent(scs.stroke) ? 0 : parseFloat(scs.strokeWidth) || 0,
        ) * (graphic ? scaleOf(graphic) : 1);
      const covers =
        s.localName === 'rect' &&
        !!m &&
        Math.abs(m.b) < 1e-6 &&
        Math.abs(m.c) < 1e-6 &&
        r.left + inset <= box.left &&
        r.top + inset <= box.top &&
        r.right - inset >= box.right &&
        r.bottom - inset >= box.bottom;
      if (
        covers &&
        !transparent(scs.fill) &&
        Number(scs.fillOpacity || '1') === 1 &&
        plainUpTo(s, svg)
      ) {
        background = scs.fill;
        behind = false;
      } else {
        behind = true;
      }
    }
    if (behind) return { ...read, unknown: 'overlap' };
    if (background) return { ...read, background };

    // Nothing in the SVG behind the text: the first background from the SVG up.
    for (let n: Element | null = svg; n; n = n.parentElement) {
      const ncs = getComputedStyle(n);
      if (ncs.backgroundImage && ncs.backgroundImage !== 'none')
        return { ...read, unknown: 'not-solid' };
      if (!transparent(ncs.backgroundColor)) return { ...read, background: ncs.backgroundColor };
    }
    // No background anywhere: the canvas, white unless the page asks for a dark colour scheme.
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    if (scheme.includes('dark')) return { ...read, unknown: 'dark-canvas' };
    return { ...read, background: 'rgb(255, 255, 255)' };
  });
}
