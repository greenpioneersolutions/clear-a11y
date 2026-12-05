export { test, expect } from './fixture.js';
export type { A11yTestOptions, A11yTestFixtures, A11yMatcherOptions } from './fixture.js';
export {
  AUTO_SCAN_MODES,
  resolveOptions,
  type A11yOptions,
  type AutoScanMode,
  type ResolvedA11yOptions,
} from './options.js';
export type { A11y, A11yScanOptions, A11yScanResult } from './session.js';
export {
  ATTACHMENT_NAME,
  describeFailures,
  failingFindings,
  mergePages,
  mergePayloads,
  type ScanPayload,
} from './merge.js';
