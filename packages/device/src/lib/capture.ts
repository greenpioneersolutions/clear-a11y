import type {
  CaptureOptions,
  DeviceSession,
  NativeSnapshot,
  Orientation,
  ScreenCapture,
} from '../types.js';

/** Captures the current screen once: page source (normalized), screenshot, sizes. Implemented in Task 6. */
export async function captureSnapshot(
  _session: DeviceSession,
  _state: { fontScale: number; orientation: Orientation },
): Promise<NativeSnapshot> {
  throw new Error('captureSnapshot: not implemented');
}

/**
 * Captures everything native checks need for the screen currently shown: the default snapshot,
 * larger text sizes, landscape, the keyboard walk, the platform audit and screen reader speech,
 * per `options`. Restores text size and orientation afterwards. Implemented in Task 6.
 */
export async function captureScreen(
  _session: DeviceSession,
  _screen: { name: string },
  _options: CaptureOptions,
): Promise<ScreenCapture> {
  throw new Error('captureScreen: not implemented');
}
