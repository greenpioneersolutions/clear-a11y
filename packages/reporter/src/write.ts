import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ScanIndexEntryDraft, ScanResult } from '@clear-a11y/core';
import { toHtml } from './html/to-html.js';
import type { FileLockOptions } from './index-file.js';
import { appendReportToIndex, defaultIndexWarning } from './index-report.js';
import { toJson } from './json.js';
import type { RenderOptions } from './rules.js';
import { sarifToString, toSarif } from './sarif/to-sarif.js';

export const REPORT_FORMATS = ['json', 'sarif', 'html'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const REPORT_FILES: Record<ReportFormat, string> = {
  json: 'report.json',
  sarif: 'report.sarif',
  html: 'report.html',
};

export interface WrittenReport {
  format: ReportFormat;
  path: string;
}

/** Adding the scan to the local scan index (RFC 0002) after its reports are written. */
export interface WriteIndexOptions {
  /** The index file, such as `.clear-a11y/index.jsonl`. */
  path: string;
  /** The entry, from the runner's `buildIndexEntry`. Its `report` is filled in here. */
  entry: ScanIndexEntryDraft;
  /**
   * Called with a one-line message when the entry is not added: no `json` format, the lock timed
   * out, or the write failed. Default: `process.emitWarning`. The reports are written either way.
   */
  onWarning?: (message: string) => void;
  /** Lock timing, for tests. */
  lock?: FileLockOptions;
}

export interface WriteOptions extends RenderOptions {
  /** Directory that screenshot paths are relative to. Defaults to `dir`. */
  artifactsDir?: string;
  /** Repository root for repo-relative SARIF locations. */
  repoRoot?: string;
  /**
   * Also add an entry to the scan index once `report.json` is written. Needs `json` among the
   * formats. Adding the entry never fails the report write: problems go to `onWarning`.
   */
  index?: WriteIndexOptions;
}

/** Validates format names (json, sarif, html) and removes duplicates. Throws on unknown ones. */
export function parseFormats(values: readonly string[]): ReportFormat[] {
  const bad = values.filter((v) => !(REPORT_FORMATS as readonly string[]).includes(v));
  if (bad.length)
    throw new Error(
      `Unknown report format "${bad.join('", "')}". Use ${REPORT_FORMATS.join(', ')}.`,
    );
  return [...new Set(values)] as ReportFormat[];
}

/** Writes the requested formats into `dir` as report.json, report.sarif and report.html. */
export async function writeReports(
  result: ScanResult,
  dir: string,
  formats: readonly ReportFormat[] = ['json'],
  options: WriteOptions = {},
): Promise<WrittenReport[]> {
  await mkdir(dir, { recursive: true });
  const written: WrittenReport[] = [];
  for (const format of parseFormats(formats)) {
    const path = join(dir, REPORT_FILES[format]);
    const content =
      format === 'json'
        ? toJson(result)
        : format === 'sarif'
          ? sarifToString(toSarif(result, options))
          : toHtml(result, { ...options, artifactsDir: options.artifactsDir ?? dir });
    await writeFile(path, content);
    written.push({ format, path });
  }
  if (options.index) await addToIndex(options.index, written);
  return written;
}

/** Appends the scan index entry for written reports. Never throws: problems become warnings. */
async function addToIndex(index: WriteIndexOptions, written: readonly WrittenReport[]) {
  const json = written.find((w) => w.format === 'json');
  if (!json) {
    (index.onWarning ?? defaultIndexWarning)(
      `Not added to the scan index ${index.path}: the index points to report.json, so add the json format.`,
    );
    return;
  }
  await appendReportToIndex(json.path, index);
}
