import {
  resolveConfig,
  type ClearA11yConfigInput,
  type CoverageScope,
  type OptInFamily,
  type ScanResult,
} from '@clear-a11y/core';
import {
  crawlCapped,
  enginesNarrowedByConfig,
  optInFromConfig,
  reportRun,
  scanScope,
  type RunNarrowing,
  type ScanNarrowingFlags,
  type ScanTargetKind,
} from '@clear-a11y/runner';
import type { ServerContext } from './context.js';

/** One finished tool run, as the run event needs it. */
export interface ToolRun {
  /** `mcp` for scan_url, scan_repo and scan_app; `retest` for the retest tool (ADR 0031). */
  source: 'mcp' | 'retest';
  result: ScanResult;
  kind: ScanTargetKind;
  /**
   * The config the tool passed to the scanner (not `ServerOptions.config`): engines switched off
   * and opt-in families are read from what actually ran.
   */
  config: ClearA11yConfigInput;
  /**
   * How the tool's arguments and the scan's outcome narrowed the run, with the CLI's meaning of
   * each field. `enginesOff` and `pagesCapped` are filled in from `config` and the result.
   */
  flags: Omit<ScanNarrowingFlags, 'enginesOff' | 'pagesCapped'>;
  /** Folder to read the git repo name and commit from: the scanned repo, or the server's folder. */
  gitDir: string;
}

/** What a tool run covered: shared by its run event and its scan index entry, so they agree. */
export interface ToolRunCoverage {
  scope: CoverageScope;
  narrowed?: RunNarrowing;
  optIn: OptInFamily[];
}

/**
 * The CLI's scope rules for a tool run: a repo scan is `full` unless narrowed, URL and app scans
 * are `partial`, and a retest is always `partial`. Throws if `run.config` is not a valid config.
 */
export function toolRunCoverage(run: ToolRun): ToolRunCoverage {
  const config = resolveConfig(run.config);
  const coverage = scanScope(
    { kind: run.kind },
    {
      ...run.flags,
      // A crawl that stopped at its page limit left linked pages unchecked (not for retests,
      // which re-open the earlier report's pages, as in the CLI).
      pagesCapped:
        run.source !== 'retest' && run.kind !== 'repo' && crawlCapped(run.result, config.crawl),
      enginesOff: enginesNarrowedByConfig(config, run.kind),
    },
  );
  return {
    // A retest re-checks only the earlier report's findings (as `clear-a11y retest`).
    scope: run.source === 'retest' ? 'partial' : coverage.scope,
    ...(coverage.narrowed ? { narrowed: coverage.narrowed } : {}),
    optIn: optInFromConfig(config, run.kind),
  };
}

/**
 * Sends the opt-in run event for a tool run (ADR 0004, ADR 0031) with the scope rules of
 * `toolRunCoverage`. A no-op unless the server was given a config with `analytics.endpoint`.
 * Never throws and never writes to stdout: a failure is one warning on the server's logger (stderr).
 */
export async function reportToolRun(ctx: ServerContext, run: ToolRun): Promise<void> {
  const analytics = ctx.analytics;
  if (!analytics?.endpoint) return;
  const warn = (line: string) => ctx.log.warn(line.replace(/^clear-a11y: /, '').trimEnd());
  try {
    const coverage = toolRunCoverage(run);
    await reportRun({
      result: run.result,
      source: run.source,
      scope: coverage.scope,
      ...(coverage.narrowed ? { narrowed: coverage.narrowed } : {}),
      optIn: coverage.optIn,
      target: run.kind,
      analytics,
      gitDir: run.gitDir,
      env: ctx.env,
      warn,
      ...(ctx.fetch ? { fetch: ctx.fetch } : {}),
    });
  } catch (err) {
    warn(
      `analytics event not sent (${err instanceof Error ? err.message.split('\n')[0] : String(err)}). The scan is unaffected.`,
    );
  }
}
