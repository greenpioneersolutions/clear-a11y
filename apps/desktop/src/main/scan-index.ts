import { resolveConfig, type ClearA11yConfigInput, type ScanResult } from '@clear-a11y/core';
import { appendReportToIndex } from '@clear-a11y/reporter';
import {
  buildIndexEntry,
  crawlCapped,
  enginesNarrowedByConfig,
  optInFromConfig,
  repoRuntimeGaps,
  scanScope,
  type RepoRuntimeSummary,
} from '@clear-a11y/runner';
import type { TargetKind } from '../shared/api-types.js';

export interface DesktopIndexInput {
  /** The scan job's id: the entry's scan id and its folder under `<userData>/scans/`. */
  jobId: string;
  kind: TargetKind;
  /** The config the scan ran with (the job's snapshot, or the app scan's resolved config). */
  config: ClearA11yConfigInput | undefined;
  result: ScanResult;
  /** The repo scan's runtime summary, when the runner returned one. */
  runtime?: RepoRuntimeSummary;
  /** Where the scan's report.json is. */
  reportJson: string;
  /** The app's index file: `<userData>/.clear-a11y/index.jsonl`. */
  indexPath: string;
  onWarning(message: string): void;
}

/**
 * Adds a finished desktop scan to the app's scan index (RFC 0002): source `desktop`, narrowed and
 * with opt-in families by the same runner rules as the CLI. Skipped when the scan's config sets
 * `index.enabled: false`. Never throws: a failure goes to `onWarning`.
 */
export async function indexDesktopScan(input: DesktopIndexInput): Promise<boolean> {
  try {
    const config = resolveConfig(input.config ?? {});
    if (!config.index.enabled) return false;
    const { narrowed } = scanScope(
      { kind: input.kind },
      {
        enginesOff: enginesNarrowedByConfig(config, input.kind),
        pagesCapped: input.kind === 'url' && crawlCapped(input.result, config.crawl),
        ...(input.runtime ? repoRuntimeGaps(input.runtime) : {}),
      },
    );
    const entry = buildIndexEntry(input.result, {
      source: 'desktop',
      target: input.kind,
      ...(narrowed ? { narrowed } : {}),
      optIn: optInFromConfig(config, input.kind),
      scanId: input.jobId,
    });
    return await appendReportToIndex(input.reportJson, {
      path: input.indexPath,
      entry,
      onWarning: input.onWarning,
    });
  } catch (err) {
    input.onWarning(
      `Not added to the scan index; the scan was still saved. ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}
