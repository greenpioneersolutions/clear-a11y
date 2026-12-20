import type { RuleMeta, Tier } from '@clear-a11y/core';
import { totalPlayMs, type ImageAnimation } from '../lib/image-frames.js';
import { motionVerdict, type PauseControlState } from './motion-without-pause.js';

export const animatedImageWithoutPauseRule: RuleMeta = {
  id: 'visual/animated-image-without-pause',
  engine: 'engine-visual',
  wcag: ['2.2.2'],
  tier: 'likely',
  title: 'Animated image without a pause control',
  description:
    'An animated GIF, PNG or WebP plays for more than five seconds (or loops forever) next to other content, and there is no control to pause, stop or hide it. People with attention or reading difficulties are distracted from the rest of the page.',
  fix: 'Make the animation stop within five seconds (set the GIF to loop a few times only), or show a still image with a Play button, or add a visible Pause button next to it that swaps in a still image. A `<picture>` source for `prefers-reduced-motion: reduce` helps too, but does not replace a control on the page.',
};

/** "More than five seconds" (SC 2.2.2). */
const FIVE_SECONDS = 5_000;

export type AnimationLength =
  /** One frame, or not an animated format. */
  | 'still'
  /** Stops on its own within five seconds (technique G152). */
  | 'short'
  /** Loops forever or plays for more than five seconds. */
  | 'long'
  /** Animated, but how long it plays couldn't be read. */
  | 'unknown';

/** Pure: how long does this image animate, as far as its bytes tell? */
export function animationLength(a: ImageAnimation): AnimationLength {
  if (a.frames !== null && a.frames <= 1) return 'still';
  if (a.plays === Infinity) return 'long';
  const total = totalPlayMs(a);
  if (total === null) return 'unknown';
  if (total > FIVE_SECONDS) return 'long';
  // A cut-off file only gives a lower bound.
  return a.truncated ? 'unknown' : 'short';
}

export interface AnimatedImageVerdictInput {
  length: AnimationLength;
  control: PauseControlState;
  /** The page shows a still image instead when the user asks the system for reduced motion. */
  stopsWithReducedMotion: boolean;
}

/**
 * Pure verdict for visual/animated-image-without-pause. Long animations follow the motion rule's
 * verdict (`likely` without a control; `needs-review` with a control that may not work, or when
 * only `prefers-reduced-motion` stops it). An animation whose length can't be read is
 * `needs-review` unless a control was shown to work.
 */
export function animatedImageVerdict(input: AnimatedImageVerdictInput): Tier | null {
  if (input.length === 'still' || input.length === 'short') return null;
  if (input.length === 'unknown') return input.control === 'works' ? null : 'needs-review';
  return motionVerdict({
    control: input.control,
    stopsWithReducedMotion: input.stopsWithReducedMotion,
  });
}

/** Image boxes smaller than this (both sides, CSS px) are icons or spinners' dots, not content. */
export const MIN_IMAGE_SIDE = 16;
/** Some other content must be on the page for "presented in parallel with other content". */
export const MIN_OTHER_TEXT = 20;

export interface ImageCandidate {
  width: number;
  height: number;
  /** A loading indicator: progressbar, aria-busy, or a spinner/loader by name. */
  progressLike: boolean;
  /** Characters of visible text on the page outside the image. */
  otherText: number;
}

/** Pure: is this image worth reading? Loading indicators are exempt (Understanding 2.2.2). */
export function isImageCandidate(c: ImageCandidate): boolean {
  if (c.progressLike) return false;
  if (c.width < MIN_IMAGE_SIDE && c.height < MIN_IMAGE_SIDE) return false;
  return c.otherText >= MIN_OTHER_TEXT;
}
