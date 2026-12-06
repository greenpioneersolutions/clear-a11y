import type { Platform, ScreenCapture } from '../types.js';

/** Writes a capture as `<dir>/capture.json` plus its XML sources and PNGs. Implemented in Task 8. */
export async function saveCapture(_dir: string, _capture: ScreenCapture): Promise<void> {
  throw new Error('saveCapture: not implemented');
}

/** Reads a capture written by `saveCapture`, re-parsing its page sources. Implemented in Task 8. */
export async function loadCapture(_dir: string): Promise<ScreenCapture> {
  throw new Error('loadCapture: not implemented');
}

/** Every capture under `<root>/<platform>/<screen>/`, sorted by platform then screen. Implemented in Task 8. */
export async function loadCaptures(_root: string, _platform?: Platform): Promise<ScreenCapture[]> {
  throw new Error('loadCaptures: not implemented');
}
