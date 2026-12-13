import type { RuleMeta, Tier } from '@clear-a11y/core';
import { contrastRatio, parseCssColor } from '../lib/color.js';

export const linkColorOnlyRule: RuleMeta = {
  id: 'visual/link-color-only',
  engine: 'engine-visual',
  wcag: ['1.4.1'],
  tier: 'violation',
  title: 'Link differs from the text around it only by color',
  description:
    'A link inside text has no underline, border, weight, style or icon to set it apart, so only its color shows it is a link. When that color is under 3:1 against the text around it (WCAG failure F73), people who cannot tell the colors apart cannot find the link. A link at 3:1 or more still needs a cue other than color on hover and on focus (technique G183).',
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

const opaque = (c: string): boolean => (parseCssColor(c)?.a ?? 0) > 0;

/**
 * Pure: the cues other than color that tell the link apart from the text around it, in its
 * resting state. `icon` is true when the link holds an image or an icon drawn with ::before or
 * ::after.
 */
export function restCues(link: LinkTextStyle, text: LinkTextStyle, icon: boolean): LinkCue[] {
  const cues: LinkCue[] = [];
  if (link.decorated && !text.decorated) cues.push('underline');
  if (link.border && !text.border) cues.push('border');
  // A step of 300 is the difference between normal (400) and bold (700) text.
  if (Math.abs(link.fontWeight - text.fontWeight) >= 300) cues.push('weight');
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

/** Pure: WCAG contrast between the link and text colors; undefined when either is translucent. */
export function linkTextContrast(link: LinkTextStyle, text: LinkTextStyle): number | undefined {
  const a = parseCssColor(link.color);
  const b = parseCssColor(text.color);
  if (!a || !b || a.a < 1 || b.a < 1 || link.repainted || text.repainted) return undefined;
  return contrastRatio(a, b);
}

export interface LinkColorOnlyInput {
  /** The link shares a line with text that is not a link: it sits inside a sentence. */
  sameLine: boolean;
  cues: LinkCue[];
  /** Link to text contrast; undefined when it can't be read from computed colors. */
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
 * - A strong cue (underline, border, weight, style, icon) passes. A weak cue (font, size, case,
 *   shadow, background) is not reported and not recorded as a pass.
 * - No cue and under 3:1 against the text: `violation` when the link sits inside a sentence
 *   (F73, measured), `needs-review` when it is on a line of its own.
 * - No cue and the same color as the text: `needs-review` (nothing marks it as a link; whether that
 *   fails 1.4.1 or another criterion is a person's call).
 * - No cue and 3:1 or more: G183 also needs a cue other than color on hover and focus. Both
 *   present passes; either missing is `needs-review`; not measured says nothing.
 * - Colors that can't be compared (translucent, opacity, filter): `needs-review`.
 */
export function detectLinkColorOnly(input: LinkColorOnlyInput): LinkColorOnlyVerdict {
  const strong = input.cues.filter((c) => STRONG.has(c));
  if (strong.length) return { pass: true, cues: strong };
  if (input.cues.length) return undefined;
  const { ratio } = input;
  if (ratio === undefined) return { pass: false, tier: 'needs-review', kind: 'unmeasured' };
  if (ratio < SAME_COLOR) return { pass: false, tier: 'needs-review', kind: 'same-style' };
  if (ratio < LINK_TEXT_CONTRAST)
    return {
      pass: false,
      tier: input.sameLine ? 'violation' : 'needs-review',
      kind: 'low-contrast',
    };
  if (input.hover === undefined || input.focus === undefined) return undefined;
  if (input.hover && input.focus) return { pass: true, cues: [] };
  return { pass: false, tier: 'needs-review', kind: 'no-state-cue' };
}
