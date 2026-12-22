import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { FocusIndicator } from './focus-not-visible.js';

export const focusNotVisibleForcedColorsRule: RuleMeta = {
  id: 'keyboard/focus-not-visible-forced-colors',
  engine: 'engine-keyboard',
  wcag: ['2.4.7'],
  tier: 'needs-review',
  title: 'Focus indicator disappears in forced colors mode',
  description:
    "The focus indicator on this control is drawn only with a box shadow or a background color. In forced colors mode (Windows contrast themes), the browser removes box shadows and replaces author colors with the user's own, so nothing on screen changes when the control receives focus. Sighted keyboard users who rely on a contrast theme lose track of where they are. Always needs review: WCAG is tested without user settings, so this is about the user's own theme, not the page's default look.",
  fix: 'Keep a real outline in the focus style; forced colors mode keeps outlines and repaints them in the theme color. Next to a box-shadow ring, add a transparent one that only shows in forced colors mode: `button:focus-visible { box-shadow: 0 0 0 3px #1a5fb4; outline: 2px solid transparent; outline-offset: 2px; }`. Or adjust the style in `@media (forced-colors: active) { button:focus-visible { outline: 2px solid CanvasText; } }`.',
};

/**
 * The focused element's computed indicator properties, read while it has focus (`ActiveInfo`).
 * Forced colors mode keeps outlines (repainted in a system color, even a transparent one), drops
 * box shadows, and paints every background in the theme's background color.
 */
export interface IndicatorCss {
  /** An outline is drawn: style not `none`/`hidden` and width above zero (any color). */
  outline: boolean;
  /** The element, or its `::before`/`::after`, has a box shadow. */
  shadow: boolean;
  /** The element, or its `::before`/`::after`, has a background color that isn't transparent. */
  background: boolean;
}

/**
 * True when a stop's focus indicator may vanish in forced colors mode, so it is worth measuring
 * again with `forced-colors: active` emulated: it draws no outline, and it has a box shadow or a
 * background color, which that mode drops or repaints. Pure.
 */
export function forcedColorsCandidate(css: IndicatorCss | undefined): boolean {
  return !!css && !css.outline && (css.shadow || css.background);
}

/** What the forced colors budget decides for a stop whose indicator showed in normal colors. */
export type ForcedColorsDecision =
  /** Measure it again with forced colors emulated. */
  | 'check'
  /** Not needed: it draws an outline, has no shadow or background, or its style was checked. */
  | 'skip'
  /** It needs a check, but the cap (`keyboard.focusVisibleForcedColorsMaxStops`) is spent. */
  | 'cap';

/**
 * Bounds the extra cost of the forced colors check: one stop per focus style group, only
 * candidates (`forcedColorsCandidate`), at most `max` per page state. Pure state machine.
 */
export class ForcedColorsBudget {
  private readonly checked = new Set<string>();
  private used = 0;
  private skippedByCap = 0;

  constructor(private readonly max: number) {}

  /** The decision for a stop of focus style group `key` whose indicator was visible. */
  decide(key: string, css: IndicatorCss | undefined): ForcedColorsDecision {
    if (!forcedColorsCandidate(css) || this.checked.has(key)) return 'skip';
    if (this.used >= this.max) {
      this.skippedByCap++;
      this.checked.add(key);
      return 'cap';
    }
    this.checked.add(key);
    this.used++;
    return 'check';
  }

  /** Candidate styles left unchecked because the cap was spent. */
  get capped(): number {
    return this.skippedByCap;
  }

  /** Checks made so far. */
  get count(): number {
    return this.used;
  }
}

/**
 * The tier for a stop measured again in forced colors mode, or `null`. Only `none` (no pixel
 * changed, around the element or anywhere in the viewport) is reported, and only as
 * `needs-review`: WCAG 2.4.7 is evaluated without user overrides, so a person decides whether
 * this matters for the site's users. A weak change is left alone.
 */
export function forcedColorsTier(indicator: FocusIndicator): Tier | null {
  return indicator === 'none' ? 'needs-review' : null;
}

/** "a box shadow", "a background color" or "a box shadow and a background color". Pure. */
export function droppedIndicator(css: IndicatorCss): string {
  const parts = [css.shadow ? 'a box shadow' : '', css.background ? 'a background color' : ''];
  return parts.filter(Boolean).join(' and ') || 'colors';
}

/** The yes/no question for a reviewer. Context first, question last. */
export const FORCED_COLORS_QUESTION =
  'With forced colors emulated, nothing changed on screen when this control received keyboard focus. With a Windows contrast theme on (or `forced-colors: active` emulated in the browser’s developer tools), can you see where focus is when you Tab to this control?';
