import type { ClearA11yConfig, ScanResult } from '@clear-a11y/core';
import type { DeviceSession, Logger, ScreenCapture, SessionOptions } from '@clear-a11y/device';

export interface AppScanOptions {
  /** Uses `config.native` (appId, app, platform, appiumUrl, screens, ...). */
  config: ClearA11yConfig;
  /** Report folder for evidence crops. */
  outDir?: string;
  log?: Logger;
  /** Called after each screen is scanned. */
  onScreen?: (screen: string, findings: number) => void;
  signal?: AbortSignal;
  /** Test seam. Default: `openSession` from @clear-a11y/device. */
  openSession?: (options: SessionOptions) => Promise<DeviceSession>;
}

export interface CaptureScanOptions {
  config: ClearA11yConfig;
  log?: Logger;
  outDir?: string;
  /** `ScanResult.targets`. Default: the app ids of the captures. */
  targets?: readonly string[];
  startedAt?: string;
}

/**
 * Scans a native app (ADR 0026): opens an Appium session, visits each screen in
 * `config.native.screens` (or the launch screen), captures it and runs the native engines.
 * Implemented in Task 14.
 */
export async function scanApp(_options: AppScanOptions): Promise<ScanResult> {
  throw new Error('scanApp: not implemented');
}

/**
 * Runs the native engines on screens that were already captured (recordings, test adapters)
 * and returns a ScanResult like any other scan. No device needed. Implemented in Task 14.
 */
export async function scanCaptures(
  _captures: readonly ScreenCapture[],
  _options: CaptureScanOptions,
): Promise<ScanResult> {
  throw new Error('scanCaptures: not implemented');
}
