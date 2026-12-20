import type { RuleMeta } from '@clear-a11y/core';

export const metaViewportZoomBlockedRule: RuleMeta = {
  id: 'static/meta-viewport-zoom-blocked',
  engine: 'engine-static',
  wcag: ['1.4.4'],
  tier: 'violation',
  title: 'Meta viewport blocks zoom',
  description:
    'The page\'s `<meta name="viewport">` stops people from zooming in on a phone or tablet with a value axe-core does not recognize, such as `user-scalable=invalid` or `maximum-scale=no`. Browsers treat unknown values as "no zoom" (or a maximum scale below 2), so people with low vision cannot enlarge the text to 200%.',
  fix: 'Remove `user-scalable` and `maximum-scale` from the viewport meta tag. `<meta name="viewport" content="width=device-width, initial-scale=1">` is enough. If you must keep `maximum-scale`, set it to 2 or more (5 is better).',
};

/** The viewport keys this rule reads, with their raw values (the last occurrence wins, as in browsers). */
export interface ViewportProperties {
  userScalable?: string;
  maximumScale?: string;
}

/**
 * Pure: reads `key=value` pairs from a viewport `content` attribute. Pairs are separated by
 * commas, semicolons or whitespace, and whitespace around `=` is allowed (browsers accept all of
 * these). Keys are case-insensitive; a later key replaces an earlier one. Empty values are skipped.
 */
export function parseViewportContent(content: string): ViewportProperties {
  const out: ViewportProperties = {};
  const pair = /([^\s=,;]+)\s*=\s*([^\s,;]*)/g;
  for (const m of content.matchAll(pair)) {
    const key = (m[1] ?? '').toLowerCase();
    const value = (m[2] ?? '').trim();
    // An empty value is ignored, as axe-core does: browsers disagree on it.
    if (!value) continue;
    if (key === 'user-scalable') out.userScalable = value;
    else if (key === 'maximum-scale') out.maximumScale = value;
  }
  return out;
}

/**
 * Pure: the number at the start of a value, as `strtod` reads it ("1.5x" -> 1.5), or null when
 * the value doesn't start with a number. This is how browsers read viewport numbers.
 */
export function numericPrefix(value: string): number | null {
  const m = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(value.trim());
  return m ? Number(m[0]) : null;
}

/**
 * Pure: does this `user-scalable` value allow zoom? Follows ACT rule b4f0c3 and Chromium:
 * `yes`, `device-width`, `device-height` and numbers of at least 1 (or at most -1) allow it;
 * `no`, numbers between -1 and 1, and unknown values ("invalid") block it.
 */
export function userScalableAllowsZoom(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (v === 'yes' || v === 'device-width' || v === 'device-height') return true;
  if (v === 'no') return false;
  const n = numericPrefix(v);
  return n !== null && Math.abs(n) >= 1;
}

/**
 * Pure: the maximum zoom a `maximum-scale` value allows, or null when it puts no limit (a
 * negative number means "auto"). `yes` is 1, `device-width` and `device-height` are 10, `no` and
 * unknown values are 0 (Chromium's reading, and ACT rule b4f0c3 fails them).
 */
export function maximumScaleOf(value: string): number | null {
  const v = value.trim().toLowerCase();
  if (v === 'device-width' || v === 'device-height') return 10;
  if (v === 'yes') return 1;
  const n = numericPrefix(v);
  if (n === null) return 0;
  return n < 0 ? null : n;
}

/** Zoom below 200% fails SC 1.4.4. */
export const MIN_MAXIMUM_SCALE = 2;

export type ZoomBlock =
  | { property: 'user-scalable'; value: string }
  | { property: 'maximum-scale'; value: string; scale: number };

/**
 * Pure verdict for a viewport `content` attribute: what blocks zooming to 200%, or null when
 * nothing does. `user-scalable` is checked first, as it blocks zoom completely.
 */
export function viewportBlocksZoom(content: string): ZoomBlock | null {
  const props = parseViewportContent(content);
  if (props.userScalable !== undefined && !userScalableAllowsZoom(props.userScalable)) {
    return { property: 'user-scalable', value: props.userScalable };
  }
  if (props.maximumScale !== undefined) {
    const scale = maximumScaleOf(props.maximumScale);
    if (scale !== null && scale < MIN_MAXIMUM_SCALE) {
      return { property: 'maximum-scale', value: props.maximumScale, scale };
    }
  }
  return null;
}
