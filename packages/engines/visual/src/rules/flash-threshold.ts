import type { RuleMeta, Tier } from '@clear-a11y/core';
import { FLASH, type FlashMeasure } from '../lib/flash-analysis.js';

export const flashThresholdRule: RuleMeta = {
  id: 'visual/flash-threshold',
  engine: 'engine-visual',
  wcag: ['2.3.1'],
  tier: 'violation',
  title: 'Content flashes more than three times a second',
  description:
    'Part of the page flashes more than three times in one second, over an area larger than the general flash and red flash thresholds allow. Flashing like this can cause seizures in people with photosensitive epilepsy, and headaches or nausea in others.',
  fix: 'Remove the flashing, or slow it to three flashes a second or fewer. If it must stay, make the flashing part much smaller (under 21,824 CSS px², about 148 x 148 px, in any 341 x 256 px area), or make the change softer (less than 10% change in relative luminance, and no saturated red).',
};

/** Why a flash was reported. */
export type FlashReason =
  /** Measured above both thresholds, with page time controlled. */
  | 'measured'
  /** Above the frequency limit, over a rectangle of about 80% of the area limit only. */
  | 'near-limit'
  /** Part of the flashing area also changed while page time was stopped: its timing is unknown. */
  | 'uncontrolled'
  /** Its cells change in opposite directions at once: a moving pattern more than a flash. */
  | 'moving';

/**
 * Pure verdict for visual/flash-threshold.
 *
 * - `violation`: more than three flashes in one second, measured with page time controlled, over
 *   a rectangle of at least the area limit (a quarter of a 10 degree visual field, 21,824 CSS px²).
 * - `needs-review`: the same frequency over a rectangle of only about 80% of the limit (the real
 *   flashing area may be a little larger than the largest rectangle it fills, or split in parts
 *   that add up to more), or where part of the rectangle also changed while page time was stopped
 *   (an APNG or WebP image, a CSS background image or a worker's canvas, whose real speed isn't
 *   known), or where the change looks like a moving pattern (some cells get brighter while others
 *   get darker, `coherence` below 0.6): a large high-contrast pattern sliding fast can be a
 *   hazard too, but whether it is a flash needs a person.
 */
export function flashVerdict(m: FlashMeasure): { tier: Tier; reason: FlashReason } {
  if (!m.controlled) return { tier: 'needs-review', reason: 'uncontrolled' };
  if (m.coherence < FLASH.minCoherence) return { tier: 'needs-review', reason: 'moving' };
  if (m.level === 'over') return { tier: 'violation', reason: 'measured' };
  return { tier: 'needs-review', reason: 'near-limit' };
}

const px = (n: number) => `${Math.round(n).toLocaleString('en-US')} CSS px²`;

/**
 * Pure: the finding's message, and its question when it is `needs-review`. `source` names what
 * flashes ("This area", "This animated GIF").
 */
export function flashReport(
  m: FlashMeasure,
  reason: FlashReason,
  source: string,
): { message: string; question?: string } {
  const flashes = Math.floor(m.transitions / 2);
  const what =
    m.kind === 'red'
      ? 'a saturated red flash (red flash threshold)'
      : 'a change in brightness of at least 10% of the range (general flash threshold)';
  const rate = `${m.transitions} transitions in one second, about ${flashes} flashes, measured at ${FLASH.fps} frames a second`;
  const area =
    m.level === 'over'
      ? `over at least ${px(m.areaPx)}, more than the ${px(m.limitPx)} limit (a quarter of a 10 degree field of view, 341 x 256 px)`
      : `over ${px(m.areaPx)}, a little under the ${px(m.limitPx)} limit (a quarter of a 10 degree field of view, 341 x 256 px)`;
  const head = `${source} flashes with ${what}: ${rate}, ${area}.`;
  if (reason === 'measured')
    return {
      message: `${head} More than three flashes a second over an area this large can cause seizures in people with photosensitive epilepsy.`,
    };
  if (reason === 'near-limit')
    return {
      message: `${head} The largest rectangle it fills is measured; the whole flashing area may be larger, or made of parts that add up to more.`,
      question:
        'The flashing part is close to the area limit. Is the whole area that flashes at the same time larger than a quarter of a 341 x 256 px rectangle (about 148 x 148 px)?',
    };
  if (reason === 'moving')
    return {
      message: `${head} Its parts change in opposite directions at the same time, which is what a moving pattern (stripes, text or a picture sliding past) does, rather than the whole area flashing at once.`,
      question:
        'This area changes quickly, but like a moving pattern more than a flash. Watching it at normal speed, does the area flash, or look like it flickers, more than three times in any one second?',
    };
  return {
    message: `${head} Part of that area also changed while the page's clock was stopped (for example an animated PNG or WebP image, a CSS background image or a canvas drawn off the main thread), so its real speed could not be measured.`,
    question:
      'Part of this area kept changing while the page was paused, so its speed could not be measured. Watching it at normal speed, does it flash more than three times in any one second?',
  };
}
