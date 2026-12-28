import type { RuleMeta, Tier } from '@clear-a11y/core';
import { contrastRatio, parseCssColor } from '../lib/color.js';

export const linkColorOnlyRule: RuleMeta = {
  id: 'visual/link-color-only',
  engine: 'engine-visual',
  wcag: ['1.4.1'],
  tier: 'violation',
  title: 'Link differs from the text around it only by color',
  description:
    'A link inside text has no underline, border, weight, style or icon to set it apart, so only its color shows it is a link. When that color is under 3:1 against the text around it (WCAG failure F73), people who cannot tell the colors apart cannot find the link, even if an underline appears when the link is hovered or focused: they have to find it first. A link at 3:1 or more still needs a cue other than color on hover and on focus (technique G183).',
  fix: 'Keep the underline on links in text (the browser default), or give them another cue that is not color: a bottom border, bold weight or an icon. If you remove the underline, make the link color at least 3:1 against the text and add an underline on hover and on focus.',
};

/** Contrast between link and text color that G183 accepts as a difference people can see. */
export const LINK_TEXT_CONTRAST = 3;
/** Below this, the link and the text are the same color for practical purposes. */
const SAME_COLOR = 1.1;

/** Computed style of the link, or of the text around it, as far as telling them apart goes. */
export interface LinkTextStyle {
  /** Effective text color (`-webkit-text-fill-color` when set, else `color`). */
  color: string;
  /** An underline, overline or line-through is drawn on this text. */
  decorated: boolean;
  /** A visible border on any side, or an outline. */
  border: boolean;
  boxShadow: boolean;
  textShadow: boolean;
  /** Background color of the element itself (often transparent). */
  background: string;
  backgroundImage: boolean;
  fontWeight: number;
  fontStyle: string;
  fontFamily: string;
  fontSize: number;
  textTransform: string;
  fontVariantCaps: string;
  /** Opacity or a filter changes how the color is painted, so computed colors are not enough. */
  repainted: boolean;
}

/** What sets the link apart without color. Strong cues are certain; weak ones may be. */
export type LinkCue =
  | 'underline'
  | 'border'
  | 'weight'
  | 'weight-step'
  | 'style'
  | 'icon'
  | 'font'
  | 'size'
  | 'case'
  | 'shadow'
  | 'background'
  | 'background-image';

const STRONG: ReadonlySet<LinkCue> = new Set(['underline', 'border', 'weight', 'style', 'icon']);

const sameFont = (a: string, b: string) =>
  a.replace(/["'\s]/g, '').toLowerCase() === b.replace(/["'\s]/g, '').toLowerCase();

/** True when the color paints something. Colors we can't parse (oklch, color()) count as painted. */
const opaque = (c: string): boolean => {
  const parsed = parseCssColor(c);
  return parsed ? parsed.a > 0 : c.trim() !== '' && c.trim() !== 'transparent';
};

/**
 * Pure: the cues other than color that tell the link apart from the text around it, in its
 * resting state. `icon` is true when the link holds an image or an icon drawn with ::before or
 * ::after.
 */
export function restCues(link: LinkTextStyle, text: LinkTextStyle, icon: boolean): LinkCue[] {
  const cues: LinkCue[] = [];
  if (link.decorated && !text.decorated) cues.push('underline');
  if (link.border && !text.border) cues.push('border');
  // A step of 300 is the difference between normal (400) and bold (700) text; a smaller step
  // (semibold) may or may not be visible.
  const step = Math.abs(link.fontWeight - text.fontWeight);
  if (step >= 300) cues.push('weight');
  else if (step >= 100) cues.push('weight-step');
  if (link.fontStyle !== text.fontStyle) cues.push('style');
  if (icon) cues.push('icon');
  if (!sameFont(link.fontFamily, text.fontFamily)) cues.push('font');
  if (Math.abs(link.fontSize - text.fontSize) >= Math.max(1, text.fontSize * 0.15))
    cues.push('size');
  if (link.textTransform !== text.textTransform || link.fontVariantCaps !== text.fontVariantCaps)
    cues.push('case');
  if ((link.boxShadow && !text.boxShadow) || (link.textShadow && !text.textShadow))
    cues.push('shadow');
  if (opaque(link.background) && link.background !== text.background) cues.push('background');
  if (link.backgroundImage && !text.backgroundImage) cues.push('background-image');
  return cues;
}

/**
 * Pure: true when hovering or focusing the link adds a cue other than a color change: a line,
 * a border or outline (the focus ring), a shadow, a weight or style change, or a background.
 */
export function stateAddsCue(rest: LinkTextStyle, state: LinkTextStyle): boolean {
  return (
    (state.decorated && !rest.decorated) ||
    (state.border && !rest.border) ||
    (state.boxShadow && !rest.boxShadow) ||
    (state.textShadow && !rest.textShadow) ||
    Math.abs(state.fontWeight - rest.fontWeight) >= 300 ||
    state.fontStyle !== rest.fontStyle ||
    (state.backgroundImage && !rest.backgroundImage) ||
    (opaque(state.background) && state.background !== rest.background)
  );
}

/**
 * Pure: WCAG contrast between the link color and the text color, the highest over the given
 * text styles (so a `violation` needs every reference under 3:1). Undefined when any color is
 * translucent, isn't `rgb()`, or is repainted by opacity, a filter or a blend mode.
 */
export function linkTextContrast(
  link: LinkTextStyle,
  ...texts: LinkTextStyle[]
): number | undefined {
  const a = parseCssColor(link.color);
  if (!a || a.a < 1 || link.repainted || !texts.length) return undefined;
  let best = 0;
  for (const text of texts) {
    const b = parseCssColor(text.color);
    if (!b || b.a < 1 || text.repainted) return undefined;
    best = Math.max(best, contrastRatio(a, b));
  }
  return best;
}

/**
 * Pure: a block's own style as a reference for its text. Its border, shadow and background are
 * drawn around the box, not on the letters, so they can't cancel a link's cue.
 */
export function asTextReference(block: LinkTextStyle): LinkTextStyle {
  return {
    ...block,
    border: false,
    boxShadow: false,
    background: 'rgba(0, 0, 0, 0)',
    backgroundImage: false,
  };
}

export interface LinkColorOnlyInput {
  /**
   * The link sits in a sentence: it shares a line with text that is not a link and is longer
   * than the link's own text (axe-core's test for a link in a block of text).
   */
  inSentence: boolean;
  /**
   * Cues against each reference style (the block's own text style, and the style most of the
   * text around the link has). A strong cue must hold against every reference to pass; any cue
   * against any reference keeps the rule from reporting.
   */
  cues: LinkCue[][];
  /** Link to text contrast (the highest over the references); undefined when it can't be read. */
  ratio: number | undefined;
  /** Hovering adds a cue other than color; undefined when hover wasn't measured. */
  hover?: boolean;
  /** Focusing adds a cue other than color; undefined when focus wasn't measured. */
  focus?: boolean;
}

export type LinkColorOnlyKind =
  /** Color under 3:1 against the text is the only difference (F73). */
  | 'low-contrast'
  /** Same color, no other cue: nothing shows it is a link. */
  | 'same-style'
  /** 3:1 or more, but hover or focus adds no cue other than color (G183 not met). */
  | 'no-state-cue'
  /** No cue other than color, and the colors could not be compared. */
  | 'unmeasured';

export type LinkColorOnlyVerdict =
  /** A cue other than color: verified, recorded as a pass (ADR 0003). */
  | { pass: true; cues: LinkCue[] }
  | { pass: false; tier: Tier; kind: LinkColorOnlyKind }
  /** A weak cue, or a state that wasn't measured: say nothing. */
  | undefined;

/**
 * Pure analysis for visual/link-color-only.
 *
 * - A strong cue (underline, border, weight, style, icon) against every reference passes. A weak
 *   cue (weight step, font, size, case, shadow, background), or a strong cue against only some
 *   references, is not reported and not recorded as a pass.
 * - No cue and under 3:1 against the text: `violation` when the link sits inside a sentence
 *   (F73, measured), `needs-review` when it is on a line of its own or next to a word or two. A
 *   cue that shows only on hover or focus doesn't change this (G183 accepts state-only cues only
 *   from 3:1), so the states are not measured for these links.
 * - No cue and the same color as the text: `needs-review` (nothing marks it as a link; whether that
 *   fails 1.4.1 or another criterion is a person's call).
 * - No cue and 3:1 or more: G183 also needs a cue other than color on hover and focus. Both
 *   present passes; either measured without a cue is `needs-review` (even when the other state
 *   couldn't be measured, for example a link that blurs itself on focus); otherwise nothing.
 * - Colors that can't be compared (translucent, opacity, filter): `needs-review`.
 */
export function detectLinkColorOnly(input: LinkColorOnlyInput): LinkColorOnlyVerdict {
  const [first = [], ...rest] = input.cues;
  const strong = first.filter((c) => STRONG.has(c) && rest.every((r) => r.includes(c)));
  if (strong.length) return { pass: true, cues: strong };
  if (input.cues.some((c) => c.length)) return undefined;
  const { ratio } = input;
  if (ratio === undefined) return { pass: false, tier: 'needs-review', kind: 'unmeasured' };
  if (ratio < SAME_COLOR) return { pass: false, tier: 'needs-review', kind: 'same-style' };
  if (ratio < LINK_TEXT_CONTRAST)
    return {
      pass: false,
      tier: input.inSentence ? 'violation' : 'needs-review',
      kind: 'low-contrast',
    };
  // One state measured without a cue is enough to miss G183; a pass needs both.
  if (input.hover === false || input.focus === false)
    return { pass: false, tier: 'needs-review', kind: 'no-state-cue' };
  if (input.hover && input.focus) return { pass: true, cues: [] };
  return undefined;
}
