import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import {
  ScanIndexEntrySchema,
  type RunEventSource,
  type RunEventTargetType,
  type ScanIndexEntry,
} from '@clear-a11y/core';
import { rewriteJsonLines, type FileLockOptions } from './index-file.js';

/**
 * Listing and pruning the scan index (RFC 0002) for `clear-a11y history`. Filtering, ordering and
 * the text are pure; `pruneIndex` rewrites the file under the index lock.
 */

/** Which entries `clear-a11y history` lists. Every field narrows the list; none lists everything. */
export interface HistoryFilter {
  source?: RunEventSource;
  target?: RunEventTargetType;
  /** Keep entries with a page view (covered or incomplete) whose URL starts with this. */
  urlPrefix?: string;
  /** Keep entries that finished at or after this time. */
  since?: Date;
}

const time = (entry: ScanIndexEntry): number => new Date(entry.finishedAt).getTime();

/** Every URL an entry lists, covered page views first, each once. */
export function entryUrls(entry: ScanIndexEntry): string[] {
  return [...new Set([...entry.pages, ...(entry.incomplete ?? [])].map((view) => view.url))];
}

/**
 * The entries that match `filter`, newest first. Entries that finished at the same time keep the
 * later line first, because the index is appended in order.
 */
export function filterHistory(
  entries: readonly ScanIndexEntry[],
  filter: HistoryFilter = {},
): ScanIndexEntry[] {
  const since = filter.since?.getTime();
  const prefix = filter.urlPrefix;
  return entries
    .map((entry, line) => ({ entry, line }))
    .filter(({ entry }) => {
      if (filter.source && entry.source !== filter.source) return false;
      if (filter.target && entry.target !== filter.target) return false;
      if (since !== undefined && time(entry) < since) return false;
      if (prefix !== undefined && !entryUrls(entry).some((url) => url.startsWith(prefix)))
        return false;
      return true;
    })
    .sort((a, b) => time(b.entry) - time(a.entry) || b.line - a.line)
    .map(({ entry }) => entry);
}

/** Absolute path of an entry's `report.json`: `report` is relative to the index file's folder. */
export function indexReportPath(indexPath: string, entry: Pick<ScanIndexEntry, 'report'>): string {
  return resolve(dirname(resolve(indexPath)), entry.report);
}

/** `path` relative to `cwd` when it is inside it, else absolute. */
function shown(path: string, cwd: string): string {
  const rel = relative(cwd, path);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : path;
}

/** Index content comes from scanned pages: keep terminal control characters out of the output. */
function printable(text: string): string {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?');
}

/** `2026-12-10 14:03 UTC`. */
export function formatWhen(finishedAt: string): string {
  const date = new Date(finishedAt);
  if (Number.isNaN(date.getTime())) return printable(finishedAt);
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export interface HistoryTextOptions {
  /** The index file the entries came from. */
  indexPath: string;
  /** Paths inside this folder are shown relative to it. Default `process.cwd()`. */
  cwd?: string;
  /** Entries in the index before filtering, when the list was filtered. */
  total?: number;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * The text `clear-a11y history` prints: a heading line, then per scan when, source, target and
 * narrowing; the first URL (or repo) and how many more; finding counts by tier; the report path.
 */
export function historyToText(
  entries: readonly ScanIndexEntry[],
  options: HistoryTextOptions,
): string {
  const cwd = options.cwd ?? process.cwd();
  const index = shown(resolve(cwd, options.indexPath), cwd);
  const filtered = options.total !== undefined && options.total !== entries.length;
  if (entries.length === 0) {
    return filtered
      ? `No scans match (${plural(options.total ?? 0, 'scan')} in ${index}).\n`
      : `No scans in ${index}.\n`;
  }
  const lines = [
    `${plural(entries.length, 'scan')}${filtered ? ` of ${options.total}` : ''} in ${index}, newest first.`,
  ];
  for (const entry of entries) {
    const urls = entryUrls(entry);
    const first = urls[0] === undefined ? '(no page views)' : printable(urls[0]);
    const more = urls.length > 1 ? ` and ${urls.length - 1} more` : '';
    const truncated = entry.pagesTruncated ? ' (list truncated: see the report)' : '';
    const narrowed = entry.narrowed ? `  narrowed to ${entry.narrowed}` : '';
    const { violation, likely, needsReview } = entry.counts;
    const report = shown(indexReportPath(resolve(cwd, options.indexPath), entry), cwd);
    lines.push(
      '',
      `${formatWhen(entry.finishedAt)}  ${entry.source}  ${entry.target}${narrowed}`,
      `  ${first}${more}${truncated}`,
      `  ${violation} violation, ${likely} likely, ${needsReview} needs review`,
      `  Report: ${printable(report)}`,
    );
  }
  return lines.join('\n') + '\n';
}

export interface PruneKeepOptions {
  /** Also remove entries that finished before this time. */
  before?: Date;
  /** Whether a report file exists. Default `existsSync`. */
  reportExists?: (path: string) => boolean;
}

export type PruneReason = 'missing-report' | 'older';

/**
 * Why `clear-a11y history prune` removes an entry, or undefined to keep it: it finished before
 * `before`, or its report file (resolved against the index's folder) no longer exists.
 */
export function pruneReason(
  indexPath: string,
  entry: ScanIndexEntry,
  options: PruneKeepOptions = {},
): PruneReason | undefined {
  if (options.before && time(entry) < options.before.getTime()) return 'older';
  const exists = options.reportExists ?? existsSync;
  return exists(indexReportPath(indexPath, entry)) ? undefined : 'missing-report';
}

export interface PruneIndexOptions extends PruneKeepOptions {
  /** Lock timing, for tests. */
  lock?: FileLockOptions;
}

export interface PruneIndexResult {
  kept: number;
  removed: number;
  /** Removed because their report file no longer exists. */
  missingReport: number;
  /** Removed because they finished before `before`. */
  older: number;
  /** Lines that didn't parse (such as a torn last line), dropped by the rewrite. */
  skipped: number;
}

/**
 * Removes entries whose report no longer exists, and with `before` also older ones (`pruneReason`).
 * The file is rewritten under the index lock, so concurrent appends are not lost. Lines that don't
 * parse are dropped; JSON lines that aren't entries this version can read (a newer schema) are
 * kept. A missing index stays missing, and no lock or folder is created for it.
 */
export async function pruneIndex(
  indexPath: string,
  options: PruneIndexOptions = {},
): Promise<PruneIndexResult> {
  if (!existsSync(indexPath))
    return { kept: 0, removed: 0, missingReport: 0, older: 0, skipped: 0 };
  let missingReport = 0;
  let older = 0;
  const result = await rewriteJsonLines(
    indexPath,
    (value) => {
      const parsed = ScanIndexEntrySchema.safeParse(value);
      if (!parsed.success) return true;
      const reason = pruneReason(indexPath, parsed.data, options);
      if (reason === 'older') older++;
      else if (reason === 'missing-report') missingReport++;
      return reason === undefined;
    },
    options.lock,
  );
  return { ...result, missingReport, older };
}
