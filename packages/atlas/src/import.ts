import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { readIndex } from '@clear-a11y/reporter';
import type { ActorInput, AtlasStore } from './store.js';

export interface ImportProblem {
  /** The report path, or the index entry's scan id when the path couldn't be read. */
  where: string;
  message: string;
}

export interface ImportResult {
  /** Scans stored for the first time (or upgraded with their index entry). */
  imported: number;
  /** Reports already in Atlas. */
  unchanged: number;
  /** Index lines that didn't parse, from `readIndex`. */
  skippedLines: number;
  problems: ImportProblem[];
}

export interface ImportOptions {
  /** Recorded as the sender of every scan imported. */
  actor?: ActorInput;
}

const emptyResult = (): ImportResult => ({
  imported: 0,
  unchanged: 0,
  skippedLines: 0,
  problems: [],
});

/**
 * Imports a project's scan index (`.clear-a11y/index.jsonl`, RFC 0002) and the report of each
 * entry. Safe to run again: reports already stored are counted as `unchanged`. A report that
 * can't be read or doesn't validate is listed in `problems` and the rest still import.
 */
export async function importIndex(
  store: AtlasStore,
  indexPath: string,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const out = emptyResult();
  const { entries, skipped } = await readIndex(indexPath);
  out.skippedLines = skipped;
  const base = dirname(resolve(indexPath));
  for (const entry of entries) {
    const reportPath = resolve(base, entry.report);
    let reportJson: string;
    try {
      reportJson = await readFile(reportPath, 'utf8');
    } catch (err) {
      out.problems.push({ where: entry.report, message: (err as Error).message });
      continue;
    }
    try {
      const { created } = store.ingest({
        reportJson,
        entry,
        reportPath,
        ...(options.actor ? { actor: options.actor } : {}),
      });
      if (created) out.imported++;
      else out.unchanged++;
    } catch (err) {
      out.problems.push({ where: entry.report, message: (err as Error).message });
    }
  }
  return out;
}

/** How deep `importReportFolder` looks for `report.json` files. */
export const REPORT_FOLDER_MAX_DEPTH = 6;
/** The most reports one `importReportFolder` call reads. */
export const REPORT_FOLDER_MAX_REPORTS = 10_000;

/** Finds `report.json` files under `dir`, skipping `node_modules` and dot folders. */
async function findReports(dir: string, depth: number, found: string[]): Promise<void> {
  if (depth > REPORT_FOLDER_MAX_DEPTH || found.length >= REPORT_FOLDER_MAX_REPORTS) return;
  let names;
  try {
    names = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const d of names) {
    if (found.length >= REPORT_FOLDER_MAX_REPORTS) return;
    if (d.isFile() && d.name === 'report.json') found.push(join(dir, d.name));
    else if (d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules') {
      await findReports(join(dir, d.name), depth + 1, found);
    }
  }
}

/**
 * Imports every `report.json` under `dir`: report folders from before the scan index existed.
 * These scans have no index entry, so they open and reopen findings but never mark one fixed
 * (RFC 0003). Importing the index afterwards upgrades the reports it lists.
 */
export async function importReportFolder(
  store: AtlasStore,
  dir: string,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const out = emptyResult();
  const reports: string[] = [];
  await findReports(resolve(dir), 0, reports);
  for (const reportPath of reports) {
    try {
      const reportJson = await readFile(reportPath, 'utf8');
      const { created } = store.ingest({
        reportJson,
        reportPath,
        ...(options.actor ? { actor: options.actor } : {}),
      });
      if (created) out.imported++;
      else out.unchanged++;
    } catch (err) {
      out.problems.push({ where: reportPath, message: (err as Error).message });
    }
  }
  return out;
}
