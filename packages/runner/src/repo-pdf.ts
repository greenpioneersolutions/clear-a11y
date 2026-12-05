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
  const out: RepoPdfScan = { findings: [], pages: [], notices: [] };
  const listed = await listSourceFiles(root, ['.'], {
    extensions: ['pdf'],
    exclude: repoConfig.exclude,
    maxFiles: config.pdf.maxDocuments,
    maxFileBytes: config.pdf.maxBytes,
  });
  if (!listed.files.length) return out;
  const status = await validator.available();
  if (!status.ok) {
    out.notices.push(`PDF checks skipped: ${status.reason}.`);
    return out;
  }
  if (listed.truncated)
    out.notices.push(
      `Only the first ${config.pdf.maxDocuments} PDFs were checked (pdf.maxDocuments).`,
    );
  if (listed.tooLarge.length)
    out.notices.push(
      `${listed.tooLarge.length} PDF(s) larger than pdf.maxBytes were not checked: ${listed.tooLarge.slice(0, 5).join(', ')}.`,
    );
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
  return out;
}
