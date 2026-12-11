import { basename, join, resolve } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import type { ClearA11yConfig } from '@clear-a11y/core';
import { appendReportToIndex, REPORT_FILES, type FileLockOptions } from '@clear-a11y/reporter';
import { buildIndexEntry, optInFromConfig } from '@clear-a11y/runner';
import { tabScanNarrowing } from './run-event.js';
import type { TabScanOutput } from './scan-tab.js';

export interface TabIndexOptions {
  /** The bridge's resolved config: `index.enabled` and `index.path` decide where the entry goes. */
  config: ClearA11yConfig;
  /** The project folder `index.path` resolves against: the folder `clear-a11y connect` runs in. */
  cwd: string;
  /** Failure notices go here as warnings. */
  log: Logger;
  /** Lock timing, for tests. */
  lock?: FileLockOptions;
}

/**
 * Adds one finished Local-mode scan to the project's scan index (RFC 0002): `source: 'extension'`,
 * target `url`, with the same narrowing and opt-in families as its run event (`reportTabScan`).
 * The scan id is the name of the report folder the bridge saved it in. Does nothing when the scan
 * was not saved (no `--save`, or the save failed: the index points to a report) or when
 * `index.enabled` is false. Never throws: a failure is one warning.
 */
export async function indexTabScan(
  output: Pick<TabScanOutput, 'result' | 'interactive' | 'savedTo'>,
  options: TabIndexOptions,
): Promise<boolean> {
  const { config, log } = options;
  if (!output.savedTo || !config.index.enabled) return false;
  try {
    const narrowed = tabScanNarrowing(config, output.interactive);
    const entry = buildIndexEntry(output.result, {
      source: 'extension',
      target: 'url',
      ...(narrowed ? { narrowed } : {}),
      optIn: optInFromConfig(config, 'url'),
      scanId: basename(output.savedTo),
    });
    return await appendReportToIndex(join(output.savedTo, REPORT_FILES.json), {
      path: resolve(options.cwd, config.index.path),
      entry,
      onWarning: (message) => log.warn(message),
      ...(options.lock ? { lock: options.lock } : {}),
    });
  } catch (error) {
    // appendReportToIndex never throws; this guards building the entry, so a scan never fails on it.
    log.warn('Not added to the scan index; the report was still saved', {
      reason: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
