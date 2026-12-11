import { appendIndexEntry, indexRelativePath } from './scan-index.js';
import type { WriteIndexOptions } from './write.js';

/** Where index warnings go when the caller gives no `onWarning`. */
export const defaultIndexWarning = (message: string): void =>
  process.emitWarning(message, { code: 'CLEAR_A11Y_INDEX' });

/**
 * Appends the scan index entry (RFC 0002) for a scan whose `report.json` is already on disk at
 * `reportJson`: sets the entry's `report` to that file's path relative to the index's folder, then
 * appends it under the index lock. `writeReports` uses it for its `index` option; entry points
 * that save the report first and index it later use it directly (the bridge, after it has answered
 * the extension; the desktop app, which keeps its own result store).
 *
 * Never throws: a lock timeout or write error goes to `onWarning`. Returns whether it was added.
 */
export async function appendReportToIndex(
  reportJson: string,
  index: WriteIndexOptions,
): Promise<boolean> {
  try {
    const entry = { ...index.entry, report: indexRelativePath(index.path, reportJson) };
    await appendIndexEntry(index.path, entry, index.lock);
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    (index.onWarning ?? defaultIndexWarning)(
      `Not added to the scan index ${index.path}; the report was still written. ${reason}`,
    );
    return false;
  }
}
