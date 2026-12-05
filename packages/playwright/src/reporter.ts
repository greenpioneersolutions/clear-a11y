import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { SCAN_RESULT_SCHEMA_VERSION, summarize, type ScanResult } from '@clear-a11y/core';
import { parseFormats, writeReports, type ReportFormat } from '@clear-a11y/reporter';
import { VERSION } from '@clear-a11y/runner';
import { ATTACHMENT_NAME, mergePayloads, PAYLOAD_VERSION, type ScanPayload } from './merge.js';

export interface ClearA11yReporterOptions {
  /** Report folder, relative to the Playwright config's folder. Default `clear-a11y-report`. */
  outputDir?: string;
  /** Formats to write. Default all three: `json`, `sarif`, `html`. */
  formats?: ReportFormat[];
  /** Print a one-line summary at the end. Default true. */
  summary?: boolean;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Reads one `clear-a11y-scan` attachment. Returns undefined for anything else. */
export async function readPayload(
  attachment: TestResult['attachments'][number],
): Promise<ScanPayload | undefined> {
  if (attachment.name !== ATTACHMENT_NAME) return undefined;
  const text = attachment.body
    ? attachment.body.toString('utf-8')
    : attachment.path
      ? await readFile(attachment.path, 'utf-8')
      : undefined;
  if (!text) return undefined;
  const payload = JSON.parse(text) as ScanPayload;
  return payload.version === PAYLOAD_VERSION ? payload : undefined;
}

/** The canonical ScanResult for merged payloads. */
export function toScanResult(
  merged: ScanPayload,
  meta: { startedAt: string; finishedAt?: string },
): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: VERSION },
    startedAt: meta.startedAt,
    finishedAt: meta.finishedAt ?? new Date().toISOString(),
    targets: [...new Set(merged.pages.map((p) => p.url))],
    pages: merged.pages,
    findings: merged.findings,
    errors: merged.errors,
    summary: summarize(merged.findings, merged.resolved),
    resolved: merged.resolved,
    ...(merged.checked.length ? { checked: merged.checked } : {}),
  };
}

/**
 * Playwright reporter: merges the Clear A11Y scans of every test (findings deduplicated by id)
 * and writes report.json, report.sarif and report.html when the run ends.
 *
 *   reporter: [['list'], ['@clear-a11y/playwright/reporter', { outputDir: 'clear-a11y-report' }]]
 */
export default class ClearA11yReporter implements Reporter {
  private readonly payloads: ScanPayload[] = [];
  private readonly pending: Promise<void>[] = [];
  private readonly formats: ReportFormat[];
  private outputDir: string;
  private startedAt = new Date().toISOString();

  constructor(private readonly options: ClearA11yReporterOptions = {}) {
    this.formats = parseFormats(options.formats ?? ['json', 'sarif', 'html']);
    this.outputDir = resolve(options.outputDir ?? 'clear-a11y-report');
  }

  onBegin(config: FullConfig): void {
    this.startedAt = new Date().toISOString();
    const base = config.configFile ? dirname(config.configFile) : config.rootDir;
    this.outputDir = resolve(base, this.options.outputDir ?? 'clear-a11y-report');
  }

  onTestEnd(_test: TestCase, result: TestResult): void {
    for (const attachment of result.attachments) {
      this.pending.push(
        readPayload(attachment).then(
          (p) => void (p && this.payloads.push(p)),
          (err: unknown) =>
            console.warn(`Clear A11Y: could not read a scan attachment: ${String(err)}`),
        ),
      );
    }
  }

  async onEnd(): Promise<void> {
    await Promise.all(this.pending);
    if (!this.payloads.length) {
      if (this.options.summary !== false) console.log('Clear A11Y: no pages were scanned.');
      return;
    }
    const merged = mergePayloads(this.payloads);
    const result = toScanResult(merged, { startedAt: this.startedAt });
    await mkdir(this.outputDir, { recursive: true });
    for (const [path, base64] of Object.entries(merged.artifacts)) {
      const file = join(this.outputDir, path);
      if (relative(this.outputDir, file).startsWith('..')) continue;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.from(base64, 'base64'));
    }
    const written = await writeReports(result, this.outputDir, this.formats);
    if (this.options.summary === false) return;
    const t = result.summary.byTier;
    const known = merged.known.length ? `, ${merged.known.length} already in the baseline` : '';
    const html = written.find((w) => w.format === 'html') ?? written[0];
    const shown = html ? relative(process.cwd(), html.path) : this.outputDir;
    console.log(
      `Clear A11Y: ${count(result.findings.length, 'finding')} (${t['violation'] ?? 0} violation, ${t['likely'] ?? 0} likely, ${t['needs-review'] ?? 0} needs-review${known}) on ${count(result.pages.length, 'page')}. Report: ${shown.startsWith('..') && html ? html.path : shown}`,
    );
  }

  printsToStdio(): boolean {
    return false;
  }
}
