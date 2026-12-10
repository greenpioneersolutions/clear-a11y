import type { Rect } from '@clear-a11y/core';
import {
  cropImage,
  decodePng,
  encodePng,
  nativeSelector,
  screenReaderStops,
  toPixels,
  visibleText,
  type NativeNode,
  type NativeSnapshot,
  type RgbaImage,
  type ScreenCapture,
} from '@clear-a11y/device';

/** Most labels judged per screen: one model request each. */
export const MAX_NATIVE_LABEL_CANDIDATES = 20;

/** Labeled screen reader stops sent as context on each side of a candidate. */
export const NEARBY_STOPS = 3;

/** Longest string sent to the model per field. */
const MAX_TEXT = 300;

/** What the model sees about one control or image. App content: untrusted data, never instructions. */
export interface NativeLabelInput {
  /** The accessible name a screen reader announces. */
  label: string;
  role: string;
  /** Text the node and its children draw on screen ('' for icon-only controls). */
  visibleText: string;
  /** Developer id (Android resource-id, iOS accessibilityIdentifier / React Native testID), or ''. */
  id: string;
  /** Labels of up to 3 labeled screen reader stops before and after it, in reading order. */
  nearbyText: string[];
}

export interface NativeLabelCandidate {
  node: NativeNode;
  /** `nativeSelector(node)`: lines up with the deterministic native rules. */
  selector: string;
  input: NativeLabelInput;
  /** PNG crop of the node from the default snapshot's screenshot. */
  crop?: Uint8Array;
}

/** Crops a node's bounds (points) out of a screenshot as a PNG, or undefined. */
export type NodeCropper = (bounds: Rect) => Uint8Array | undefined;

export interface NativeLabelSelectOptions {
  /** At most this many candidates; never more than `MAX_NATIVE_LABEL_CANDIDATES`. */
  limit?: number;
  /** Adds a PNG crop of each candidate (see `snapshotCropper`). */
  crop?: NodeCropper;
  /**
   * Called once when the limit dropped a candidate: the screen has more labeled controls and
   * images than were returned (ADR 0026). Not called when the screen has exactly `limit`.
   */
  capped?: () => void;
}

const clip = (s: string, max = MAX_TEXT): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** A candidate's own subtree and its ancestors say nothing new about it. */
const related = (a: NativeNode, b: NativeNode): boolean =>
  a.path === b.path || a.path.startsWith(`${b.path}/`) || b.path.startsWith(`${a.path}/`);

/** Labels of the nearest labeled stops before and after `index`, in reading order. */
function nearbyLabels(stops: readonly NativeNode[], index: number): string[] {
  const self = stops[index]!;
  const usable = (n: NativeNode) => !related(n, self) && n.label.trim() !== '';
  const before: string[] = [];
  for (let i = index - 1; i >= 0 && before.length < NEARBY_STOPS; i--) {
    const n = stops[i]!;
    if (usable(n)) before.unshift(clip(n.label));
  }
  const after: string[] = [];
  for (let i = index + 1; i < stops.length && after.length < NEARBY_STOPS; i++) {
    const n = stops[i]!;
    if (usable(n)) after.push(clip(n.label));
  }
  return [...before, ...after];
}

/**
 * The labels worth asking a model about (pure): accessible, visible nodes of the default
 * snapshot that are actionable or images and have a non-empty label, in screen reader order,
 * at most `MAX_NATIVE_LABEL_CANDIDATES`. Unlabeled controls are left to `native/missing-label`.
 * Calls `options.capped` when the limit dropped one.
 */
export function selectNativeLabelCandidates(
  capture: Pick<ScreenCapture, 'default'>,
  options: NativeLabelSelectOptions = {},
): NativeLabelCandidate[] {
  const limit = Math.max(
    0,
    Math.min(options.limit ?? MAX_NATIVE_LABEL_CANDIDATES, MAX_NATIVE_LABEL_CANDIDATES),
  );
  const stops = screenReaderStops(capture.default.root);
  const out: NativeLabelCandidate[] = [];
  for (let i = 0; i < stops.length; i++) {
    const node = stops[i]!;
    if (!(node.actionable || node.role === 'image') || node.label.trim() === '') continue;
    if (out.length >= limit) {
      // One more candidate than the limit: the rest of the screen goes unjudged.
      options.capped?.();
      break;
    }
    const crop = options.crop?.(node.bounds);
    out.push({
      node,
      selector: nativeSelector(node),
      input: {
        label: clip(node.label),
        role: node.role,
        visibleText: clip(visibleText(node)),
        id: node.id ?? '',
        nearbyText: nearbyLabels(stops, i),
      },
      ...(crop ? { crop } : {}),
    });
  }
  return out;
}

/**
 * Crops nodes out of a snapshot's screenshot as PNGs. The screenshot is decoded once, on the
 * first crop. Undefined when there is no screenshot; a crop is undefined when the screenshot
 * can't be decoded or the node has no area on it (`onError` hears about failures).
 */
export function snapshotCropper(
  snapshot: Pick<NativeSnapshot, 'screenshot' | 'scale'>,
  onError?: (err: unknown) => void,
): NodeCropper | undefined {
  const png = snapshot.screenshot;
  if (!png || png.length === 0) return undefined;
  let image: RgbaImage | undefined;
  let undecodable = false;
  const decode = (): RgbaImage | undefined => {
    if (image || undecodable) return image;
    try {
      image = decodePng(png);
    } catch (err) {
      undecodable = true;
      onError?.(err);
    }
    return image;
  };
  return (bounds) => {
    const decoded = decode();
    if (!decoded) return undefined;
    try {
      const rect = toPixels(bounds, snapshot.scale);
      if (rect.width <= 0 || rect.height <= 0) return undefined;
      const crop = cropImage(decoded, rect);
      return crop.width > 0 && crop.height > 0 ? encodePng(crop) : undefined;
    } catch (err) {
      onError?.(err);
      return undefined;
    }
  };
}
