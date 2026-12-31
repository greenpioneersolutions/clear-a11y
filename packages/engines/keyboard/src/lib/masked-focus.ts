/**
 * Focus crops on a recorded flow's step that typed a value from a placeholder (ADR 0036, section
 * 4; ADR 0035, Amendment 4). The focus indicator is still measured from captures taken without the
 * mask, because the mask would change the pixels being measured. Those captures stay in memory and
 * are never saved: the evidence crop is a separate capture of the same viewport clip, taken
 * through `@clear-a11y/browser`'s `takeScreenshot` with the step's mask, while the same element
 * still has focus at the same place. When focus or layout moved, or masking refuses the shot, the
 * finding keeps its focus path and measurements and gets no crop.
 *
 * The checks are pure (`samePlace`, `focusEvidenceShot`, `claimMaskedFocusCrop`), so they
 * unit-test without a browser.
 */
import {
  takeScreenshot,
  type Page,
  type PageContext,
  type ScreenshotMasking,
} from '@clear-a11y/browser';
import type { Rect } from '@clear-a11y/core';
import { focusPanels } from './focus-evidence.js';
import { focusPlace, nextFrames } from './page-scripts.js';
import { encodePng } from './png.js';
import type { FocusMeasure } from './screenshot.js';

/**
 * Most masked focus crops attempted per flow step and viewport (one `ScreenshotMasking` each),
 * across its live page, its replays and the states opened on it. An attempt counts whether the
 * crop is stored or not: a crop masking refused, one dropped because focus or layout moved while
 * it was taken, and a hidden stop's whole-viewport crop each use one. Each attempt reads the page's
 * text twice to build and check the mask (up to 3 seconds each, ADR 0035 Amendment 3), so the extra
 * work per step stays small. Findings past the cap keep their focus path and measurements, without
 * a crop.
 */
export const MAX_MASKED_FOCUS_CROPS_PER_STEP = 3;

/**
 * Extra style for a masked focus crop: keeps Playwright's mask black when the page renders in
 * forced colors (emulated for keyboard/focus-not-visible-forced-colors, or a contrast theme).
 * Chromium would otherwise repaint the mask's background in the theme's Canvas colour, so a masked
 * field would look empty. Playwright (playwright-core 1.61) draws its mask boxes as
 * `x-pw-highlight` elements in the shadow root of an `x-pw-glass` element; `forced-color-adjust`
 * is inherited, so setting it on the host reaches them even when that root is closed. Only
 * Playwright's own elements are named: page elements that carry the mask's mark keep their forced
 * colors rendering, and the browser package's boxes over text set the property inline.
 */
export const MASK_FORCED_COLORS_STYLE =
  'x-pw-glass, x-pw-highlight { forced-color-adjust: none !important; }';

/** Masked focus crops claimed per step, keyed by the step's masking (one object per step). */
const claimed = new WeakMap<ScreenshotMasking, number>();

/**
 * Claims one of the step's masked focus crops: false once `cap` were claimed with this `masking`.
 * The count lives as long as the step's masking does.
 */
export function claimMaskedFocusCrop(
  masking: ScreenshotMasking,
  cap = MAX_MASKED_FOCUS_CROPS_PER_STEP,
): boolean {
  const n = claimed.get(masking) ?? 0;
  if (n >= cap) return false;
  claimed.set(masking, n + 1);
  return true;
}

/** What `focusPlace` reads in the page. */
export interface FocusPlace {
  focused: boolean;
  scroll: { x: number; y: number };
  rect: Rect | null;
}

/** Scroll and rect positions may differ by this much (sub-pixel rounding). */
const PLACE_TOLERANCE = 0.5;

const near = (a: number, b: number) => Math.abs(a - b) <= PLACE_TOLERANCE;

/**
 * True when the element still has focus, the window is scrolled to the same place and the
 * element's box hasn't moved or changed size: a crop taken now shows the state measured at
 * `before`. Pure.
 */
export function samePlace(before: FocusPlace, now: FocusPlace): boolean {
  if (!before.focused || !now.focused) return false;
  if (!near(before.scroll.x, now.scroll.x) || !near(before.scroll.y, now.scroll.y)) return false;
  const a = before.rect;
  const b = now.rect;
  if (!a || !b) return false;
  return near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);
}

/** Takes masked focus crops for one engine run on a masked flow step (`maskedFocusCropper`). */
export interface MaskedFocusCropper {
  /** Where the element is now (`focusPlace`). */
  place(page: Page, selector: string): Promise<FocusPlace>;
  /** Claims one crop of the step's cap (`claimMaskedFocusCrop`). */
  claim(): boolean;
  /** A capture of the viewport `clip` with the step's mask. Throws when masking refuses it. */
  capture(page: Page, clip: Rect): Promise<Buffer>;
}

/**
 * The cropper for a page context on a masked flow step with screenshots on, or undefined anywhere
 * else (off flow steps, on flow steps that typed nothing, screenshots off): there focus crops are
 * stored unmasked as before.
 */
export function maskedFocusCropper(
  ctx: Pick<PageContext, 'page' | 'screenshotMasking' | 'config'>,
): MaskedFocusCropper | undefined {
  const masking = ctx.screenshotMasking;
  if (!masking || !ctx.config.output.screenshots) return undefined;
  return {
    place: (page, selector) => page.evaluate(focusPlace, selector),
    claim: () => claimMaskedFocusCrop(masking),
    // Same options as the measured captures, so the crop matches them outside the mask. Viewport
    // clip, never full page (ADR 0035, Amendment 3). The style keeps the mask black in forced colors.
    capture: (page, clip) =>
      takeScreenshot(
        ctx,
        {
          clip,
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
          style: MASK_FORCED_COLORS_STYLE,
        },
        page,
      ),
  };
}

/**
 * The masked crop of `clip` while the stop `selector` still has focus at the place it had when its
 * focused crop was measured (`before`). Undefined, without a capture, when focus or layout moved
 * or the step's cap is spent; undefined when masking refuses the shot, or when focus or layout
 * moved while it was taken. Never returns a capture taken without the mask.
 */
export async function takeMaskedFocusCrop(
  page: Page,
  selector: string,
  before: FocusPlace,
  clip: Rect,
  cropper: MaskedFocusCropper,
): Promise<Buffer | undefined> {
  try {
    await page.evaluate(nextFrames);
    if (!samePlace(before, await cropper.place(page, selector))) return undefined;
    if (!cropper.claim()) return undefined;
    const png = await cropper.capture(page, clip);
    if (!samePlace(before, await cropper.place(page, selector))) return undefined;
    return png;
  } catch {
    // Masking refused (ADR 0035 Amendment 3), or the page went away: no crop.
    return undefined;
  }
}

/** A focus finding's evidence image, and how it was made. */
export interface FocusEvidenceShot {
  png: Buffer;
  /** The unfocused crop, the focused crop and the changed pixels side by side. */
  panels: boolean;
  /** Taken with the flow step's mask. */
  masked: boolean;
}

/**
 * The evidence screenshot for a focus finding. On a masked flow step (`masked`) only the masked
 * crop (`FocusMeasure.maskedPng`) may be used, or none: the measured crops were taken without the
 * mask. Elsewhere: the unfocused crop, the focused crop and the changed pixels side by side when
 * both crops were kept and the strip isn't too big (#192 item 3), else the focused crop alone.
 */
export function focusEvidenceShot(m: FocusMeasure, masked: boolean): FocusEvidenceShot | null {
  if (masked) return m.maskedPng ? { png: m.maskedPng, panels: false, masked: true } : null;
  const strip = m.crops ? focusPanels(m.crops.unfocused, m.crops.focused) : null;
  return strip
    ? { png: encodePng(strip), panels: true, masked: false }
    : { png: m.focusedPng, panels: false, masked: false };
}
