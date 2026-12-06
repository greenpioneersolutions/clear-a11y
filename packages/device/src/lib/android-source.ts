import type { NativeNode } from '../types.js';

export interface AndroidSourceOptions {
  /** Pixels per dp (display density / 160). Bounds are converted from pixels to dp. */
  scale: number;
}

/** Normalizes UiAutomator2 page source into a NativeNode tree. Implemented in Task 3. */
export function parseAndroidSource(_xml: string, _options: AndroidSourceOptions): NativeNode {
  throw new Error('parseAndroidSource: not implemented');
}
