import { basename, resolve } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import type { Finding, ScannedPage, SourceLocation } from '@clear-a11y/core';
import { PDF_STATE, PDF_VIEWPORT, toPdfFindings } from './findings.js';
import type { PdfValidation } from './report.js';
import type { PdfValidator } from './verapdf.js';

/** One PDF to check: a local file, and the URL findings are reported on. */
export interface PdfInput {
  /** Local path veraPDF reads. */
  path: string;
  /** The PDF's URL, or `repo:<path>` for a repo file. */
  url: string;
  linkedFrom?: string;
  source?: SourceLocation;
}

export interface PdfCheckResult {
  findings: Finding[];
  /** One entry per PDF, so reports list it as scanned (with an error when it couldn't be read). */
  documents: ScannedPage[];
}

/** A PDF as a scanned "page" in reports. */
export const pdfDocument = (url: string, error?: string): ScannedPage => ({
  url,
  viewport: PDF_VIEWPORT,
  states: [PDF_STATE],
  ...(error ? { error } : {}),
});

function resultFor(results: readonly PdfValidation[], path: string): PdfValidation | undefined {
  const full = resolve(path);
  return (
    results.find((r) => r.file === path || resolve(r.file) === full) ??
    results.find((r) => basename(r.file) === basename(path))
  );
}

/**
 * Validates local PDF files in one veraPDF run and turns the results into findings. Never throws:
 * a validator failure is reported on each document instead, so a scan always finishes.
 */
export async function checkPdfFiles(
  inputs: readonly PdfInput[],
  validator: PdfValidator,
  log: Pick<Logger, 'info' | 'warn'>,
): Promise<PdfCheckResult> {
  const out: PdfCheckResult = { findings: [], documents: [] };
  if (!inputs.length) return out;
  let results: PdfValidation[];
  try {
    results = await validator.validate(inputs.map((i) => i.path));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(`PDF checks failed: ${message}`);
    out.documents.push(...inputs.map((i) => pdfDocument(i.url, `not checked: ${message}`)));
    return out;
  }
  for (const input of inputs) {
    const result = resultFor(results, input.path);
    if (!result) {
      out.documents.push(pdfDocument(input.url, 'not checked: veraPDF returned no result'));
      continue;
    }
    if (result.error) {
      out.documents.push(pdfDocument(input.url, `veraPDF could not read it: ${result.error}`));
      continue;
    }
    const { findings, unmapped } = toPdfFindings(result, {
      url: input.url,
      ...(input.linkedFrom ? { linkedFrom: input.linkedFrom } : {}),
      ...(input.source ? { source: input.source } : {}),
    });
    out.findings.push(...findings);
    out.documents.push(pdfDocument(input.url));
    if (unmapped.length)
      log.info(
        `${input.url}: ${unmapped.length} PDF/UA rule(s) with no WCAG mapping also failed (${unmapped.join(', ')}). Run veraPDF for the full PDF/UA report.`,
      );
  }
  return out;
}
