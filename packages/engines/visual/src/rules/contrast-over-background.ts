import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { GlyphContrast } from '../lib/pixels.js';

export const contrastOverBackgroundRule: RuleMeta = {
  id: 'visual/contrast-over-background',
  engine: 'engine-visual',
  wcag: ['1.4.3'],
  tier: 'violation',
  title: 'Low contrast text over an image or gradient',
  description:
    'Text sits on a background image, gradient or overlapping element, and the real rendered pixels behind the letters do not have enough contrast (4.5:1, or 3:1 for large text). Rules scanners cannot compute this; people with low vision or in bright light cannot read it.',
  fix: 'Put a solid or semi-opaque scrim behind the text, darken or lighten the image where the text sits, or move the text off the image. Check the contrast against the lightest (or darkest) part of the background behind the letters.',
};

/**
 * Pure analysis for visual/contrast-over-background. `contrast` holds per-glyph-pixel ratios
 * against the real background. When the median fails, most of the text is hard to read:
 * `violation`. When only the worst 10% fails (part of the text over a busy area): `likely`.
 */
export function detectContrastOverBackground(
  contrast: GlyphContrast | undefined,
  threshold: number,
): Tier | undefined {
  if (!contrast || contrast.samples < 20) return undefined;
  if (contrast.median < threshold) return 'violation';
  if (contrast.p10 < threshold) return 'likely';
  return undefined;
}

/** Fewest frames a moving background must be measured in before every-frame failure is a violation. */
export const MIN_VIOLATION_FRAMES = 5;

/** One frame of text over a moving background (#188 lead 3). */
export interface FrameContrast {
  /** Page time of the frame, from the start of the stepped animations (ms). */
  atMs: number;
  glyphs: GlyphContrast | undefined;
}

export interface MovingContrastInput {
  /**
   * Every change behind the text was paused and stepped by the engine (Web Animations, videos,
   * SMIL), so the frames are the same on every run. False when something the engine can't step
   * (a script timer, a canvas) changed the background while it was paused.
   */
  controlled: boolean;
  /** The text has one known color (not gradient text). */
  colorKnown: boolean;
}

export interface MovingContrastVerdict {
  /** Undefined when no frame fails. */
  tier: Tier | undefined;
  /** Frames where the text fails (median or the worst 10% under the threshold). */
  failing: number;
  /** Frames whose background was measured (at least 20 glyph pixels). */
  measured: number;
  /** Index of the measured frame with the lowest median, when any was measured. */
  worst: number | undefined;
}

/**
 * Pure analysis for visual/contrast-over-background when the background moves (video, a
 * carousel, an animated gradient; #188 lead 3). Each frame is judged as one shot would be
 * (`detectContrastOverBackground`). It is a `violation` only when the text fails in every frame
 * by its median, at least `MIN_VIOLATION_FRAMES` frames were taken and each had its background
 * measured, the frames were stepped (reproducible), and the text color is known. Any other
 * failing frame gives `likely`: which frame a reader sees depends on when they look. No failing
 * frame: no tier.
 */
export function detectContrastOverMovingBackground(
  frames: readonly FrameContrast[],
  threshold: number,
  input: MovingContrastInput,
): MovingContrastVerdict {
  const tiers = frames.map((f) => detectContrastOverBackground(f.glyphs, threshold));
  const failing = tiers.filter((t) => t !== undefined).length;
  let measured = 0;
  let worst: number | undefined;
  frames.forEach((f, i) => {
    if (!f.glyphs || f.glyphs.samples < 20) return;
    measured++;
    const w = worst === undefined ? undefined : frames[worst]?.glyphs;
    if (!w || f.glyphs.median < w.median) worst = i;
  });
  if (!failing) return { tier: undefined, failing, measured, worst };
  const everyFrame =
    frames.length >= MIN_VIOLATION_FRAMES &&
    measured === frames.length &&
    tiers.every((t) => t === 'violation');
  const tier = everyFrame && input.controlled && input.colorKnown ? 'violation' : 'likely';
  return { tier, failing, measured, worst };
}
