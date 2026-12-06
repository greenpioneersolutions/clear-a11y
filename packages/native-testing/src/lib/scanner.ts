import type { ClearA11yConfigInput, Finding, Tier } from '@clear-a11y/core';
import type { Platform } from '@clear-a11y/device';

export interface NativeA11yOptions {
  /** Clear A11Y config (the `native` section's fontScales/orientation don't apply: tests drive the app). */
  config?: ClearA11yConfigInput;
  /** Lowest tier that fails `expectNoViolations`. Default `violation`; `off` never fails. */
  failOn?: Tier | 'off';
  /** A previous clear-a11y JSON report: findings already in it never fail a test. */
  baseline?: string;
  /** Where `writeReports` writes. Default `.clear-a11y`. */
  outDir?: string;
  formats?: Array<'json' | 'sarif' | 'html'>;
}

/** One screen as a test runner sees it. */
export interface ScreenInput {
  platform: Platform;
  appId: string;
  /** Screen name for the report, e.g. "checkout". */
  screen: string;
  /** Raw UiAutomator2 / XCUITest page source. */
  source: string;
  /** PNG screenshot (enables contrast checks). */
  screenshot?: Uint8Array;
  /** Screenshot pixels per point (Android density / 160). Default 1. */
  scale?: number;
  /** Device label for the report. Default "device". */
  device?: string;
}

export interface NativeA11y {
  /** Scans one screen and keeps its findings for the merged report. */
  scanScreen(input: ScreenInput): Promise<Finding[]>;
  /** Findings of every screen scanned so far, deduplicated. */
  findings(): Finding[];
  /** Throws an Error listing the findings at or above `failOn` that are not in the baseline. */
  expectNoViolations(findings?: readonly Finding[]): void;
  /** Writes the merged report; returns the written file paths. */
  writeReports(): Promise<string[]>;
}

/** The test-runner-neutral entry point. Implemented in Task 18. */
export function createNativeA11y(_options: NativeA11yOptions = {}): NativeA11y {
  throw new Error('createNativeA11y: not implemented');
}
