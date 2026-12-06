import type { DeviceSession, SessionOptions } from '../types.js';

export type AppiumStatus = { ok: true; version: string } | { ok: false; reason: string };

/** Checks that an Appium server answers at `appiumUrl`. Never throws. Implemented in Task 5. */
export async function appiumStatus(
  _appiumUrl: string,
  _fetchFn?: typeof fetch,
): Promise<AppiumStatus> {
  throw new Error('appiumStatus: not implemented');
}

/** Starts an Appium session on the app. Implemented in Task 5. */
export async function openSession(_options: SessionOptions): Promise<DeviceSession> {
  throw new Error('openSession: not implemented');
}
