import type { WriteIndexOptions } from '@clear-a11y/reporter';
import { buildIndexEntry } from '@clear-a11y/runner';
import { toolRunCoverage, type ToolRun } from './analytics.js';
import type { ServerContext } from './context.js';

/**
 * The `index` option for `writeReports` when a tool stores a scan (RFC 0002): one entry in the
 * project's scan index, with the store's `s-…` id as its scan id and the same narrowing and opt-in
 * families as the tool's run event. Undefined when the server keeps no index (`index.enabled`
 * false, or a remote server). Never throws: a problem building the entry is one warning, and the
 * scan is stored without it.
 */
export function toolIndexOptions(
  ctx: ServerContext,
  run: ToolRun,
  scanId: string,
): WriteIndexOptions | undefined {
  if (!ctx.indexPath) return undefined;
  const warn = (message: string) => ctx.log.warn(message);
  try {
    const { narrowed, optIn } = toolRunCoverage(run);
    const entry = buildIndexEntry(run.result, {
      source: run.source,
      target: run.kind,
      ...(narrowed ? { narrowed } : {}),
      optIn,
      scanId,
    });
    return { path: ctx.indexPath, entry, onWarning: warn };
  } catch (err) {
    warn(
      `Not added to the scan index (${err instanceof Error ? err.message.split('\n')[0] : String(err)}). The scan is unaffected.`,
    );
    return undefined;
  }
}
