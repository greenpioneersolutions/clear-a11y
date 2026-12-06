import type { NativeA11yOptions } from './scanner.js';

/** The small part of a WebdriverIO browser the service uses (no webdriverio dependency). */
export interface WdioBrowserLike {
  capabilities: Record<string, unknown>;
  getPageSource(): Promise<string>;
  takeScreenshot(): Promise<string>;
  execute(script: string, ...args: unknown[]): Promise<unknown>;
  addCommand(name: string, fn: (...args: never[]) => unknown): void;
}

/**
 * WebdriverIO service: adds `browser.a11yScan(screen)` and writes the merged report after the
 * run. Register it in wdio.conf: `services: [[ClearA11yService, options]]`. Implemented in Task 18.
 */
export class ClearA11yService {
  constructor(readonly options: NativeA11yOptions = {}) {}
  async before(_capabilities: unknown, _specs: unknown, _browser: WdioBrowserLike): Promise<void> {
    throw new Error('ClearA11yService: not implemented');
  }
  async after(): Promise<void> {
    throw new Error('ClearA11yService: not implemented');
  }
}
