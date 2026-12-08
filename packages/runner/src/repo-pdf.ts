import { join } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import type { ClearA11yConfig, Finding, ScannedPage } from '@clear-a11y/core';
import { checkPdfFiles, validatorFromConfig, type PdfValidator } from '@clear-a11y/engine-pdf';
import { listSourceFiles, type RepoConfig } from '@clear-a11y/repo';

export interface RepoPdfScan {
  findings: Finding[];
  /** One entry per PDF checked (`repo:<path>`). */
  pages: ScannedPage[];
  /** Lines for the user: skipped checks, limits reached. */
  notices: string[];
  /**
   * True when a PDF in the repo went unchecked: veraPDF missing, `pdf.maxDocuments` reached, a
   * PDF over `pdf.maxBytes`, or a document veraPDF couldn't check. The repo scan then marks the
   * `pdf` family incomplete (ADR 0026), so missing PDF findings never count as fixed.
   */
  incomplete: boolean;
}

/**
 * The PDF layer of a repo scan (`engines.pdf`): validates the PDFs kept in the repo with veraPDF.
 * Findings are reported on `repo:<path>` with the file as source location. Without veraPDF it
 * returns one notice and no findings; it never fails the scan.
 */
export async function scanRepoPdfs(
  root: string,
  config: Pick<ClearA11yConfig, 'pdf'>,
  repoConfig: Pick<RepoConfig, 'exclude'>,
  log: Logger,
  validator: PdfValidator = validatorFromConfig(config),
): Promise<RepoPdfScan> {
  const out: RepoPdfScan = { findings: [], pages: [], notices: [], incomplete: false };
  const listed = await listSourceFiles(root, ['.'], {
    extensions: ['pdf'],
    exclude: repoConfig.exclude,
    maxFiles: config.pdf.maxDocuments,
    maxFileBytes: config.pdf.maxBytes,
  });
  const tooLarge = () => {
    if (!listed.tooLarge.length) return;
    out.incomplete = true;
    out.notices.push(
      `${listed.tooLarge.length} PDF(s) larger than pdf.maxBytes were not checked: ${listed.tooLarge.slice(0, 5).join(', ')}.`,
    );
  };
  if (!listed.files.length) {
    tooLarge();
    return out;
  }
  const status = await validator.available();
  if (!status.ok) {
    out.notices.push(`PDF checks skipped: ${status.reason}.`);
    out.incomplete = true;
    return out;
  }
  if (listed.truncated) {
    out.incomplete = true;
    out.notices.push(
      `Only the first ${config.pdf.maxDocuments} PDFs were checked (pdf.maxDocuments).`,
    );
  }
  tooLarge();
  log.info(`checking ${listed.files.length} PDF(s) with veraPDF ${status.version}`);
  const result = await checkPdfFiles(
    listed.files.map((file) => ({
      path: join(root, file),
      url: `repo:${file}`,
      source: { file, line: 1 },
    })),
    validator,
    log,
  );
  out.findings.push(...result.findings);
  out.pages.push(...result.documents);
  if (result.documents.some((d) => d.error)) out.incomplete = true;
  return out;
}
