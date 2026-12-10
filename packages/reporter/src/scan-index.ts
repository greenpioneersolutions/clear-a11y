import { dirname, relative, resolve, sep } from 'node:path';
import { ScanIndexEntrySchema, type ScanIndexEntry } from '@clear-a11y/core';
import { appendJsonLine, readJsonLines, type FileLockOptions } from './index-file.js';

/**
 * Appends one entry to the scan index (RFC 0002) at `indexPath`, creating its folder: one JSON line
 * written while holding the index lock (`<indexPath>.lock`). Throws a `TypeError` if the entry
 * doesn't match `ScanIndexEntrySchema`, and `FileLockTimeoutError` if another writer holds the
 * lock too long.
 */
export async function appendIndexEntry(
  indexPath: string,
  entry: ScanIndexEntry,
  opts: FileLockOptions = {},
): Promise<void> {
  const parsed = ScanIndexEntrySchema.safeParse(entry);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'entry'}: ${i.message}`);
    throw new TypeError(`Invalid scan index entry (${problems.join('; ')}).`);
  }
  await appendJsonLine(indexPath, parsed.data, opts);
}

export interface ReadIndexResult {
  /** Valid entries, oldest first (file order). */
  entries: ScanIndexEntry[];
  /** Lines skipped because they didn't parse (such as a torn last line) or don't match the schema. */
  skipped: number;
}

/** Reads the scan index at `indexPath`. A missing file reads as empty. Doesn't take the lock. */
export async function readIndex(indexPath: string): Promise<ReadIndexResult> {
  const { values, skipped } = await readJsonLines(indexPath);
  const entries: ScanIndexEntry[] = [];
  let invalid = 0;
  for (const value of values) {
    const parsed = ScanIndexEntrySchema.safeParse(value);
    if (parsed.success) entries.push(parsed.data);
    else invalid++;
  }
  return { entries, skipped: skipped + invalid };
}

/** Path of `file` relative to the folder of the index at `indexPath`, with `/` separators. */
export function indexRelativePath(indexPath: string, file: string): string {
  return relative(dirname(resolve(indexPath)), resolve(file))
    .split(sep)
    .join('/');
}
