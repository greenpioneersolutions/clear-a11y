import type { Logger } from '@clear-a11y/browser';
import type { ClearA11yConfig } from '@clear-a11y/core';
import {
  enginesNarrowedByConfig,
  optInFromConfig,
  reportRun,
  scanNarrowing,
  type GitRunner,
  type ReportRunOptions,
  type ReportRunOutcome,
  type RunNarrowing,
} from '@clear-a11y/runner';
import type { TabScanOutput } from './scan-tab.js';

/**
 * Stands for the engines a Local scan runs without interactive checks: only the ones that read the
 * page as it is. Any non-empty list tells `scanNarrowing` that only some engines ran.
 */
const IN_PLACE_ONLY = ['in-place'] as const;

/**
 * How a Local scan was narrowed, by the same rules as a CLI URL scan (`scanNarrowing`): `engines`
 * when the config switches off a default check, or when the interactive engines did not run (the
 * user did not opt in, or the tab left the opted-in origin). Undefined when nothing narrowed it.
 */
export function tabScanNarrowing(
  config: ClearA11yConfig,
  interactive: boolean | undefined,
): RunNarrowing | undefined {
  return scanNarrowing({
    enginesOff: enginesNarrowedByConfig(config, 'url'),
    ...(interactive === true ? {} : { engines: IN_PLACE_ONLY }),
  });
}

export interface TabRunEventOptions {
  /** The bridge's resolved config (`clear-a11y connect --config`); its `analytics` section decides whether anything is sent. */
  config: ClearA11yConfig;
  /** Failure notices go here as warnings (the `connect` command logs warnings to stderr). */
  log: Logger;
  env?: NodeJS.ProcessEnv;
  fetch?: ReportRunOptions['fetch'];
  /** Folder to read the repo name and commit from. Default: the bridge's working directory, as for CLI URL scans. */
  gitDir?: string;
  git?: GitRunner;
  timeoutMs?: number;
}

/**
 * Sends the run event for one finished Local-mode scan (ADR 0031): `source: 'extension'`, always
 * `partial`, target `url`. The extension scans the tab in whatever state the user left it, so the
 * event never moves the finding lifecycle. A no-op unless `analytics.endpoint` is set; never throws.
 */
export async function reportTabScan(
  output: Pick<TabScanOutput, 'result' | 'interactive'>,
  options: TabRunEventOptions,
): Promise<ReportRunOutcome> {
  try {
    const narrowed = tabScanNarrowing(options.config, output.interactive);
    return await reportRun({
      result: output.result,
      source: 'extension',
      scope: 'partial',
      ...(narrowed ? { narrowed } : {}),
      optIn: optInFromConfig(options.config, 'url'),
      target: 'url',
      analytics: options.config.analytics,
      gitDir: options.gitDir ?? process.cwd(),
      ...(options.env ? { env: options.env } : {}),
      warn: (line) => options.log.warn(line.replace(/^clear-a11y: /, '').trim()),
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.git ? { git: options.git } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
  } catch (error) {
    // reportRun never throws; this guards the narrowing and opt-in helpers, so a scan never fails on analytics.
    const reason = error instanceof Error ? error.message : String(error);
    options.log.warn('Analytics event not sent; the scan is unaffected', { reason });
    return { status: 'failed', reason };
  }
}
