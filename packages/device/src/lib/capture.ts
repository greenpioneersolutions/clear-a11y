import type { Rect } from '@clear-a11y/core';
import type {
  CaptureOptions,
  DeviceSession,
  KeyboardStop,
  KeyboardWalk,
  NativeNode,
  NativeSnapshot,
  Orientation,
  ScreenCapture,
} from '../types.js';
import { parseAndroidSource } from './android-source.js';
import { parseIosSource } from './ios-source.js';
import { cropImage, decodePng, encodePng } from './pixels.js';
import type { RgbaImage } from './pixels.js';
import { appScreenUrl, toPixels } from './tree.js';

/** Margin (points) around a focused node in keyboard crops, so a focus ring drawn outside shows. */
const FOCUS_CROP_MARGIN = 8;

/**
 * The walk ends when focus stays on one node, or nothing has focus, for this many presses in a
 * row: more presses add nothing (the keyboard-trap check needs 5 in a row).
 */
export const STUCK_TAB_STOPS = 6;

const ignore = (): void => undefined;

/**
 * Captures the current screen once: page source (normalized), screenshot, sizes. `state.fontScale`
 * is the text size the caller set; the orientation is whatever the device reports, so a screen
 * that refuses to rotate is recorded as portrait.
 */
export async function captureSnapshot(
  session: DeviceSession,
  state: { fontScale: number; orientation: Orientation },
): Promise<NativeSnapshot> {
  const scale = await session.scale();
  const source = await session.source();
  const root =
    session.platform === 'android' ? parseAndroidSource(source, { scale }) : parseIosSource(source);
  const screenshot = await session.screenshot();
  const screen = await session.windowSize();
  const orientation = await session.orientation();
  return {
    platform: session.platform,
    root,
    screen,
    scale,
    screenshot,
    orientation,
    fontScale: state.fontScale,
  };
}

/**
 * Captures everything native checks need for the screen currently shown: the default snapshot,
 * larger text sizes, landscape, the keyboard walk, the platform audit and screen reader speech,
 * per `options`. `screen.link` (a deep link to the screen) is reopened after text size changes and
 * before the keyboard walk, so each capture starts from a freshly laid-out screen. Text size and
 * orientation are restored afterwards, also when a step throws (that error then propagates).
 */
export async function captureScreen(
  session: DeviceSession,
  screen: { name: string; link?: string },
  options: CaptureOptions,
): Promise<ScreenCapture> {
  const reopen = async (): Promise<void> => {
    if (screen.link) await session.openDeepLink(screen.link);
  };

  // Set before changing the device, cleared before restoring it: a restore runs at most once.
  let fontScaleChanged = false;
  let rotated = false;
  const restoreFontScale = async (): Promise<void> => {
    if (!fontScaleChanged) return;
    fontScaleChanged = false;
    await session.setFontScale(1);
    await reopen();
  };
  const restoreOrientation = async (): Promise<void> => {
    if (!rotated) return;
    rotated = false;
    await session.setOrientation('portrait');
  };

  try {
    const defaultSnapshot = await captureSnapshot(session, {
      fontScale: 1,
      orientation: 'portrait',
    });
    const capture: ScreenCapture = {
      platform: session.platform,
      appId: session.appId,
      screen: screen.name,
      url: appScreenUrl(session.appId, screen.name),
      device: session.device,
      default: defaultSnapshot,
      fontScaled: [],
    };

    for (const fontScale of options.fontScales) {
      fontScaleChanged = true;
      await session.setFontScale(fontScale);
      await reopen();
      capture.fontScaled.push(
        await captureSnapshot(session, { fontScale, orientation: 'portrait' }),
      );
    }
    await restoreFontScale();

    if (options.orientation) {
      rotated = true;
      await session.setOrientation('landscape');
      capture.landscape = await captureSnapshot(session, {
        fontScale: 1,
        orientation: 'landscape',
      });
      await restoreOrientation();
    }

    if (options.keyboard && session.platform === 'android') {
      await reopen();
      capture.keyboard = await walkKeyboard(session, defaultSnapshot, options.maxTabStops);
    }

    if (options.audit && session.platform === 'ios') {
      capture.platformAudit = await session.accessibilityAudit();
    }

    if (options.screenReaderStops > 0 && session.platform === 'android') {
      capture.spoken = await session.readWithScreenReader(options.screenReaderStops);
    }

    return capture;
  } finally {
    // Only has work left when a step threw. Restoring is best effort so that error propagates.
    await restoreFontScale().catch(ignore);
    await restoreOrientation().catch(ignore);
  }
}

/**
 * Presses Tab up to `maxTabStops` times, recording the focused node and crops after each press.
 * A node that already has keyboard focus before the first press is recorded first, as stop 0.
 * Ends after `STUCK_TAB_STOPS` presses in a row that leave focus on the same node, or on none.
 * Ends early with `cycled: true` when focus, having moved off the first focused node, returns to
 * it; that repeat press is not recorded as a stop. Focus that never leaves the first node (a trap)
 * is not a cycle. Sets `truncated: true` only when all `maxTabStops` presses were used with
 * neither ending; a stuck walk is not `truncated` even when its last stuck press was the last
 * allowed (engine-native reports a stuck walk as its own gap).
 */
async function walkKeyboard(
  session: DeviceSession,
  unfocused: NativeSnapshot,
  maxTabStops: number,
): Promise<KeyboardWalk> {
  const stops: KeyboardStop[] = [];
  let first: NativeNode | undefined;
  let leftFirst = false;
  let unfocusedImage: RgbaImage | undefined;

  // Out of touch mode (after an earlier walk in the same session), Android focuses the first
  // control as the screen opens, so the first Tab press already moves past it. Record that
  // control as stop 0. It gets no unfocused crop: the default screenshot may show its focus style.
  const start = deepestFocused(
    parseAndroidSource(await session.source(), { scale: unfocused.scale }),
  );
  if (start) {
    first = start;
    const stop: KeyboardStop = { index: 0, node: start };
    const region = toPixels(withMargin(start.bounds, FOCUS_CROP_MARGIN), unfocused.scale);
    const focused = cropImage(decodePng(await session.screenshot()), region);
    if (hasArea(focused)) stop.focusedCrop = encodePng(focused);
    stops.push(stop);
  }

  // Presses in a row that ended on the same node (or on no node), counting the last stop.
  let repeats = start ? 1 : 0;
  let previous: NativeNode | undefined = start;

  for (let index = 1; index <= maxTabStops; index++) {
    await session.pressTab();
    const root = parseAndroidSource(await session.source(), { scale: unfocused.scale });
    const node = deepestFocused(root);

    const repeated =
      stops.length > 0 && (node && previous ? isStuckOn(node, previous) : !node && !previous);
    repeats = repeated ? repeats + 1 : 1;
    previous = node;

    if (!node) {
      if (first) leftFirst = true;
      stops.push({ index });
      if (repeats >= STUCK_TAB_STOPS) return { stops, cycled: false };
      continue;
    }
    if (!first) {
      first = node;
    } else if (!sameNode(node, first)) {
      leftFirst = true;
    } else if (leftFirst && stops.length >= 2) {
      return { stops, cycled: true };
    }

    const stop: KeyboardStop = { index, node };
    const region = toPixels(withMargin(node.bounds, FOCUS_CROP_MARGIN), unfocused.scale);
    const focused = cropImage(decodePng(await session.screenshot()), region);
    if (hasArea(focused)) {
      stop.focusedCrop = encodePng(focused);
      if (unfocused.screenshot) {
        unfocusedImage ??= decodePng(unfocused.screenshot);
        const before = cropImage(unfocusedImage, region);
        if (hasArea(before)) stop.unfocusedCrop = encodePng(before);
      }
    }
    stops.push(stop);
    if (repeats >= STUCK_TAB_STOPS) return { stops, cycled: false };
  }
  // The loop used all `maxTabStops` presses without cycling or getting stuck: the walk was cut.
  // `maxTabStops: 0` asks for no presses, so nothing was cut.
  return maxTabStops > 0 ? { stops, cycled: false, truncated: true } : { stops, cycled: false };
}

/** The deepest node with keyboard focus (the first in document order on a tie), if any. */
function deepestFocused(root: NativeNode): NativeNode | undefined {
  let found: NativeNode | undefined;
  let foundDepth = -1;
  const visit = (node: NativeNode, depth: number): void => {
    if (node.focused && depth > foundDepth) {
      found = node;
      foundDepth = depth;
    }
    for (const child of node.children) visit(child, depth + 1);
  };
  visit(root, 0);
  return found;
}

/** The same element in two page sources: same tree path, or the same developer id. */
/**
 * Focus did not move: the same element at the same place in the tree. Stricter than `sameNode`,
 * because list rows often share one id (Android resource-id, React Native testID) and moving
 * from row to row is progress, not a stuck walk.
 */
function isStuckOn(a: NativeNode, b: NativeNode): boolean {
  return a.path === b.path && a.id === b.id;
}

function sameNode(a: NativeNode, b: NativeNode): boolean {
  return a.path === b.path || (!!a.id && a.id === b.id);
}

function withMargin(rect: Rect, margin: number): Rect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    width: rect.width + 2 * margin,
    height: rect.height + 2 * margin,
  };
}

const hasArea = (image: RgbaImage): boolean => image.width > 0 && image.height > 0;
