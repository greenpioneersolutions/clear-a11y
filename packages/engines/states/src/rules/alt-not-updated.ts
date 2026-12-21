import type { RuleMeta } from '@clear-a11y/core';

export const altNotUpdatedRule: RuleMeta = {
  id: 'states/alt-not-updated',
  engine: 'engine-states',
  wcag: ['1.1.1'],
  tier: 'needs-review',
  title: 'Alt text not updated when the image changes',
  description:
    'Pressing a control (a carousel\'s "Next", a colour swatch, a thumbnail, a tab) swaps an image for a different one, but the image keeps its old alt text. Screen reader users are still told what the first picture showed, while everyone else sees the new one. This is the failure W3C describes as F20 ("not updating text alternatives when changes to non-text content occur").',
  fix: 'Update the alt text in the same script that changes the image: set `img.alt` together with `img.src`. Or keep one image element per picture, each with its own alt, and show or hide them.',
};

/** One image as read before and after pressing a control. */
export interface ImageRead {
  /** The src attribute (resolved), or the chosen source of a `<picture>`. */
  src: string;
  alt: string;
  /** Visible and on screen. */
  shown: boolean;
  /** The image had loaded to a picture larger than 2 × 2 px (not a lazy-load placeholder). */
  loaded: boolean;
}

/** A path without its query, hash and size suffix: `/img/shoe-800w.jpg?v=2` -> `/img/shoe.jpg`. */
export function pictureKey(src: string): string {
  const path = (src.split(/[?#]/)[0] ?? '').toLowerCase();
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash + 1);
  const file = path.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : '';
  // Responsive copies of one picture: "-800w", "@2x", "-400x300", "_small".
  const base = stem.replace(
    /[-_@](?:\d{2,4}w|\dx|\d{2,4}x\d{2,4}|small|medium|large|thumb|thumbnail)$/,
    '',
  );
  return `${dir}${base}${ext}`;
}

const PLAYBACK = /\b(pause|play|stop|resume|start|animation|animations|motion|gif)\b/i;
const STILL = /(?:^|[-_./])(still|static|paused|poster|frame|first-frame)(?:[-_.]|$)/;

/**
 * A control that pauses or plays an animation: pausing swaps a moving picture for a still frame of
 * the same picture, so the alt text rightly stays (2.2.2's pause button).
 */
export function isPlaybackControl(name: string): boolean {
  return PLAYBACK.test(name);
}

/**
 * Pure analysis for states/alt-not-updated (F20). True when the image showed a picture with alt
 * text before the press, shows a different picture after it, and kept the same alt text. A lazy
 * image that loads its real source, a responsive copy of the same picture (another size), or a
 * still frame of it (`still.gif`, `poster.jpg`) is not a new picture.
 */
export function detectAltNotUpdated(before: ImageRead, after: ImageRead): boolean {
  const alt = before.alt.replace(/\s+/g, ' ').trim();
  if (!alt || !before.shown || !after.shown || !before.loaded) return false;
  if (after.alt.replace(/\s+/g, ' ').trim() !== alt) return false;
  if (!before.src || !after.src || before.src === after.src) return false;
  if (before.src.startsWith('data:') !== after.src.startsWith('data:')) return false;
  const was = pictureKey(before.src);
  const now = pictureKey(after.src);
  if (was === now) return false;
  return (
    !STILL.test(now.slice(now.lastIndexOf('/') + 1)) &&
    !STILL.test(was.slice(was.lastIndexOf('/') + 1))
  );
}
