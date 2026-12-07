import { readFileSync } from 'node:fs';
import { parseScanResult } from '@clear-a11y/reporter';

/** Read errors that mean "there is no baseline yet" rather than "the baseline is broken". */
const MISSING_CODES = new Set(['ENOENT', 'ENOTDIR']);

const isMissingFile = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  MISSING_CODES.has(String((error as { code?: unknown }).code));

/**
 * The finding ids in a previous clear-a11y JSON report (`report.json`). Findings with these ids
 * never fail `expectNoViolations`. A missing file is an empty baseline, so the first run (before
 * any report exists) works. A file that is not a clear-a11y JSON report throws.
 */
export function readBaseline(path: string): Set<string> {
  let text: string;
  try {
    text = readFileSync(path, 'utf-8');
  } catch (error) {
    if (isMissingFile(error)) return new Set();
    throw error;
  }
  let ids: string[];
  try {
    ids = parseScanResult(text).findings.map((f) => f.id);
  } catch (error) {
    throw new Error(`Clear A11Y baseline is not a clear-a11y JSON report: ${path}`, {
      cause: error,
    });
  }
  return new Set(ids);
}
