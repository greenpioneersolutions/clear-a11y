import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Engine, Page, PageContext } from '@clear-a11y/browser';
import type { ClearA11yConfig, Finding, OptInFamily, ScannedPage } from '@clear-a11y/core';
import { checkPdfFiles, pdfDocument } from './check.js';
import { collectPdfCandidates, selectPdfUrls } from './discover.js';
import { ENGINE_NAME } from './engine-name.js';
import { createVeraPdfValidator, type PdfValidator } from './verapdf.js';

export { ENGINE_NAME };

export interface PdfEngineOptions {
  /** The validator to use. Default: the veraPDF command line, configured by `config.pdf`. */
  validator?: PdfValidator;
}

/** The PDF engine: an Engine that also lists the PDFs it checked. */
export interface PdfEngine extends Engine {
  /** PDFs checked since the last call, as scanned "pages" for the report. */
  takeDocuments(): ScannedPage[];
  /**
   * `['pdf']` once a PDF this engine should have checked went unchecked (veraPDF unavailable,
   * `pdf.maxDocuments` reached, a failed download or a veraPDF failure), else `[]`. Cumulative.
   */
  incompleteFamilies(): readonly OptInFamily[];
}

/** The validator `config.pdf` describes. */
export function validatorFromConfig(config: Pick<ClearA11yConfig, 'pdf'>): PdfValidator {
  const { verapdf, profile, timeoutMs } = config.pdf;
  return createVeraPdfValidator({
    ...(verapdf ? { command: verapdf } : {}),
    ...(profile ? { profile } : {}),
    timeoutMs,
  });
}

type Download = { ok: true; bytes: Buffer } | { ok: false; error: string };

/**
 * Downloads a PDF with the page's browser context: same cookies (so PDFs behind a login work),
 * and the same network path, so the egress guard checks every request and redirect.
 */
export async function downloadPdf(
  page: Page,
  url: string,
  options: { maxBytes: number; timeoutMs: number; origin?: string },
): Promise<Download> {
  let response;
  try {
    response = await page.context().request.get(url, {
      timeout: options.timeoutMs,
      maxRedirects: 5,
      failOnStatusCode: false,
    });
  } catch (err) {
    return { ok: false, error: `could not download: ${String(err).split('\n')[0]}` };
  }
  try {
    if (!response.ok())
      return { ok: false, error: `could not download: HTTP ${response.status()}` };
    if (options.origin && new URL(response.url()).origin !== options.origin)
      return { ok: false, error: 'not checked: redirected to another origin' };
    const declared = Number(response.headers()['content-length']);
    if (declared > options.maxBytes)
      return { ok: false, error: `not checked: larger than pdf.maxBytes (${declared} bytes)` };
    const bytes = await response.body();
    if (bytes.length > options.maxBytes)
      return { ok: false, error: `not checked: larger than pdf.maxBytes (${bytes.length} bytes)` };
    if (!bytes.subarray(0, 1024).includes('%PDF-'))
      return { ok: false, error: 'not checked: the response is not a PDF' };
    return { ok: true, bytes };
  } finally {
    await response.dispose().catch(() => undefined);
  }
}

/**
 * Validates PDFs linked from scanned pages with veraPDF (PDF/UA-1, or a profile you configure).
 * Opt-in (`engines.pdf`), read-only: it reads links and downloads PDFs through the page's browser
 * context, never touching the page. Each PDF is checked once per scan, from the default state at
 * the first viewport. Without veraPDF it logs one line and reports nothing.
 *
 * A PDF it should have checked but didn't (veraPDF missing, the `pdf.maxDocuments` cap, a failed
 * download, a document veraPDF couldn't check) marks the `pdf` family incomplete for the run
 * (ADR 0026), so missing PDF findings never count as fixed. It also reports the linking page
 * view incomplete (`ctx.reportIncomplete`): `cap` for `pdf.maxDocuments`, `incomplete` for the
 * rest. A page with no PDFs is not a gap.
 */
export function createPdfEngine(options: PdfEngineOptions = {}): PdfEngine {
  const seen = new Set<string>();
  let documents: ScannedPage[] = [];
  let validator = options.validator;
  let warned = false;
  let incomplete = false;
  return {
    name: ENGINE_NAME,
    mutatesPage: false,
    takeDocuments() {
      const taken = documents;
      documents = [];
      return taken;
    },
    incompleteFamilies() {
      return incomplete ? ['pdf'] : [];
    },
    async run(ctx: PageContext): Promise<Finding[]> {
      const first = ctx.config.viewports[0];
      if (ctx.state !== 'default' || (first && ctx.viewport.name !== first.name)) return [];
      const settings = ctx.config.pdf;
      const pageUrl = ctx.page.url() || ctx.url;
      const candidates = await ctx.page.evaluate(collectPdfCandidates);
      const unseen = selectPdfUrls(candidates, pageUrl, {
        sameOrigin: settings.sameOrigin,
        max: Number.POSITIVE_INFINITY,
      }).filter((u) => !seen.has(u));
      const urls = unseen.slice(0, Math.max(0, settings.maxDocuments - seen.size));
      // PDFs past `pdf.maxDocuments` go unchecked: the run didn't look at every PDF.
      if (urls.length < unseen.length) {
        incomplete = true;
        ctx.reportIncomplete?.('cap');
      }
      if (!urls.length) return [];

      validator ??= validatorFromConfig(ctx.config);
      const status = await validator.available();
      if (!status.ok) {
        if (!warned) ctx.log.warn(`PDF checks skipped: ${status.reason}.`);
        warned = true;
        incomplete = true;
        // Not tied to this page, but reported here too: that claims less, the safe direction.
        ctx.reportIncomplete?.('incomplete');
        return [];
      }
      for (const url of urls) seen.add(url);

      const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-pdf-'));
      try {
        const inputs = [];
        const origin = settings.sameOrigin ? new URL(pageUrl).origin : undefined;
        for (const [i, url] of urls.entries()) {
          const got = await downloadPdf(ctx.page, url, {
            maxBytes: settings.maxBytes,
            timeoutMs: ctx.config.timeoutMs,
            ...(origin ? { origin } : {}),
          });
          if (!got.ok) {
            ctx.log.info(`${url}: ${got.error}`);
            documents.push(pdfDocument(url, got.error));
            incomplete = true;
            ctx.reportIncomplete?.('incomplete');
            continue;
          }
          const path = join(dir, `${i + 1}.pdf`);
          await writeFile(path, got.bytes);
          inputs.push({ path, url, linkedFrom: ctx.url });
        }
        const result = await checkPdfFiles(inputs, validator, ctx.log);
        documents.push(...result.documents);
        if (result.documents.some((d) => d.error)) {
          incomplete = true;
          ctx.reportIncomplete?.('incomplete');
        }
        return result.findings;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
