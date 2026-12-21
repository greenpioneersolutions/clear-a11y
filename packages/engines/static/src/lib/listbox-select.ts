import { contrastRatio, parseColor, type Finding } from '@clear-a11y/core';
import { requiredRatio } from './popup-questions.js';

const CONTRAST = 'static/color-contrast';

/** axe's reason when it can't see behind a list-box `<select>`: its own options lie over it. */
const REASON = 'bgOverlap';

const reasonOf = (f: Finding): unknown => f.evidence.data?.['axeReason'];

/** One option of a list-box `<select>`, as the page draws it. */
export interface ListboxOptionRead {
  /** The option's computed text colour. */
  color: string;
  /**
   * The solid colour behind the option's text: its own background (the selection highlight on a
   * chosen option), else the first background from its group, the select and their ancestors.
   * Empty when it can't be known (an image or gradient, or a translucent colour).
   */
  background: string;
  fontSizePx: number;
  fontWeight: number;
}

/** What the page draws for a `<select multiple>` or `<select size="2+">`, read in the page. */
export interface ListboxSelectRead {
  /** Its enabled options with text, at most 50. */
  options: ListboxOptionRead[];
  /**
   * Nothing but the select and its own options is drawn at the select's centre, and nothing from
   * it up to the root is translucent, filtered, blended or masked.
   */
  plain: boolean;
}

/** Pure: the solid, opaque colour `css` paints, or undefined (translucent, or not a colour). */
function solid(css: string): ReturnType<typeof parseColor> {
  const c = parseColor(css);
  return c && c.a === 1 ? c : undefined;
}

/**
 * Pure: the lowest contrast among the options of a list-box select and the size needed for it
 * (4.5:1, or 3:1 for large text), measured from computed styles. A translucent text colour is
 * blended over the option's background. Undefined when it can't be known: something else is drawn
 * over the select, it has no option with text, or an option's background isn't one solid colour.
 */
export function listboxSelectContrast(
  read: ListboxSelectRead,
): { ratio: number; required: number; option: ListboxOptionRead } | undefined {
  if (!read.plain || read.options.length === 0) return undefined;
  let worst: { ratio: number; required: number; option: ListboxOptionRead } | undefined;
  for (const option of read.options) {
    const bg = solid(option.background);
    const fg = parseColor(option.color);
    if (!bg || !fg) return undefined;
    const mix = (f: number, b: number) => f * fg.a + b * (1 - fg.a);
    const ratio = contrastRatio({ r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b) }, bg);
    const required = requiredRatio(option.fontSizePx, option.fontWeight);
    if (!worst || ratio / required < worst.ratio / worst.required)
      worst = { ratio, required, option };
  }
  return worst;
}

/** Selectors of axe's contrast questions that a list-box select may answer (not in shadow roots). */
export function listboxSelectQuestionSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === CONTRAST &&
            f.tier === 'needs-review' &&
            reasonOf(f) === REASON &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ];
}

/**
 * Settles axe's contrast question about a `<select multiple>` or `<select size="2+">` (#231). The
 * browser draws such a select as a list box whose options lie over it, so axe asks about every
 * one ("overlapped by another element"), on any page. The options' own colours are measured
 * instead: a select whose every option has a contrast of at least 4.5:1 (3:1 for large text)
 * against its background, chosen ones included, is dropped. One under the threshold keeps the
 * question, with the weakest option's measurement in `evidence.data.listboxSelect`. A select whose
 * options can't be measured keeps the question as it was, as do questions about other elements.
 */
export function settleListboxSelectQuestions(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, ListboxSelectRead | null>,
): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) {
    const read = reads.get(f.target.selector);
    if (!read || f.ruleId !== CONTRAST || f.tier !== 'needs-review' || reasonOf(f) !== REASON) {
      out.push(f);
      continue;
    }
    const worst = listboxSelectContrast(read);
    if (!worst) {
      out.push(f);
      continue;
    }
    if (worst.ratio >= worst.required) continue;
    out.push({
      ...f,
      evidence: {
        ...f.evidence,
        data: {
          ...f.evidence.data,
          listboxSelect: {
            ratio: Math.round(worst.ratio * 100) / 100,
            required: worst.required,
            color: worst.option.color,
            background: worst.option.background,
          },
        },
      },
    });
  }
  return out;
}

/**
 * Runs in the page: for each selector that names one `<select>` drawn as a list box (`multiple`
 * or `size` above 1), its options' colours and what is drawn over it (see `ListboxSelectRead`);
 * null for anything else. Self-contained (serialized into the page); needs the page helpers.
 */
export function collectListboxSelects(
  selectors: readonly string[],
): Array<ListboxSelectRead | null> {
  const h = window.__clearA11y;
  const transparent = (c: string) => {
    const t = c.split(' ').join('');
    return (
      t === '' ||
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
  /** The first background from `from` up, '' when it is an image or gradient. */
  const backgroundOf = (from: Element): string => {
    for (let n: Element | null = from; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return '';
      if (!transparent(cs.backgroundColor)) return cs.backgroundColor;
    }
    // No background anywhere: the canvas, white unless the page asks for a dark colour scheme.
    return getComputedStyle(document.documentElement).colorScheme.includes('dark')
      ? ''
      : 'rgb(255, 255, 255)';
  };

  return selectors.map((sel): ListboxSelectRead | null => {
    const el = h ? h.query(sel) : null;
    if (!(el instanceof HTMLSelectElement) || !(el.multiple || el.size > 1)) return null;
    const box = el.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return null;
    let plain = true;
    for (let n: Element | null = el; n; n = n.parentElement) {
      if (!plainBox(getComputedStyle(n))) plain = false;
    }
    // Only the select and its own options may be drawn at its centre.
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (cx >= 0 && cy >= 0 && cx < window.innerWidth && cy < window.innerHeight) {
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top)) plain = false;
    }
    const options = Array.from(el.options)
      .filter((o) => !o.disabled && (o.text ?? '').trim() !== '')
      .filter((o) => getComputedStyle(o).display !== 'none')
      .slice(0, 50)
      .map((o): ListboxOptionRead => {
        const cs = getComputedStyle(o);
        return {
          color: cs.color,
          background: backgroundOf(o),
          fontSizePx: parseFloat(cs.fontSize),
          fontWeight: parseFloat(cs.fontWeight),
        };
      });
    return { options, plain };
  });
}
