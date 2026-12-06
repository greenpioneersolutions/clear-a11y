import type { Rect } from '@clear-a11y/core';
import type { NativeNode, NativeSnapshot, Orientation, ScreenCapture } from '../types.js';

/** `app://<appId>/<screen>`: the URL native findings are reported on. */
export function appScreenUrl(appId: string, screen: string): string {
  return `app://${appId}/${encodeURIComponent(screen)}`;
}

/**
 * The `page.viewport` of a finding on a native snapshot: the device, plus the text size and
 * orientation when they differ from the defaults. "Pixel 8 (Android 15) · text 200% · landscape".
 */
export function snapshotViewport(
  device: string,
  snapshot: Pick<NativeSnapshot, 'fontScale' | 'orientation'>,
): string {
  const parts = [device];
  if (snapshot.fontScale !== 1) parts.push(`text ${Math.round(snapshot.fontScale * 100)}%`);
  if (snapshot.orientation !== 'portrait') parts.push(snapshot.orientation);
  return parts.join(' · ');
}

/** Viewport label for a capture's default snapshot. */
export const defaultViewport = (capture: Pick<ScreenCapture, 'device'>): string => capture.device;

/**
 * A stable selector for a native node: its developer id when it has one ("id=checkout"),
 * else its type and tree path ("android.widget.Button@0/2/1").
 */
export function nativeSelector(node: Pick<NativeNode, 'id' | 'type' | 'path'>): string {
  return node.id ? `id=${node.id}` : `${node.type}@${node.path}`;
}

/** Every node of the tree in document (depth-first, pre-order) order, root first. */
export function walk(root: NativeNode): NativeNode[] {
  const out: NativeNode[] = [];
  const visit = (n: NativeNode): void => {
    out.push(n);
    for (const c of n.children) visit(c);
  };
  visit(root);
  return out;
}

/** Finds a node by path. */
export function nodeAt(root: NativeNode, path: string): NativeNode | undefined {
  return walk(root).find((n) => n.path === path);
}

/**
 * The elements a screen reader stops on when swiping, in the order it visits them: visible,
 * accessible nodes in document order. (Both TalkBack and VoiceOver follow the tree order
 * unless the app overrides it, which the page source reflects.)
 */
export function screenReaderStops(root: NativeNode): NativeNode[] {
  return walk(root).filter((n) => n.accessible && n.visible);
}

/** The visible text a node and its descendants draw, joined with spaces. */
export function visibleText(node: NativeNode): string {
  return walk(node)
    .filter((n) => n.visible && n.text.trim())
    .map((n) => n.text.trim())
    .join(' ');
}

/** Points to screenshot pixels, rounded outward and clamped to non-negative. */
export function toPixels(rect: Rect, scale: number): Rect {
  const x = Math.max(0, Math.floor(rect.x * scale));
  const y = Math.max(0, Math.floor(rect.y * scale));
  return {
    x,
    y,
    width: Math.max(0, Math.ceil((rect.x + rect.width) * scale) - x),
    height: Math.max(0, Math.ceil((rect.y + rect.height) * scale) - y),
  };
}

export const isLandscape = (o: Orientation): boolean => o === 'landscape';
