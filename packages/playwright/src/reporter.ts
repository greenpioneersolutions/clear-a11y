import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import {
  AnalyticsConfigSchema,
  IncompletePageSchema,
  OptInFamilySchema,
  SCAN_RESULT_SCHEMA_VERSION,
  incompletePagesField,
  resolveConfig,
  summarize,
  type AnalyticsConfig,
  type ClearA11yConfig,
  type ClearA11yConfigInput,
  type ScanResult,
} from '@clear-a11y/core';
import { parseFormats, writeReports, type ReportFormat } from '@clear-a11y/reporter';
import {
  buildIndexEntry,
  incompleteFamiliesField,
  reportRun,
  VERSION,
  type ReportRunOptions,
} from '@clear-a11y/runner';
import { ATTACHMENT_NAME, mergePayloads, PAYLOAD_VERSION, type ScanPayload } from './merge.js';

export interface ClearA11yReporterOptions {
  /** Report folder, relative to the Playwright config's folder. Default `clear-a11y-report`. */
  outputDir?: string;
  /** Formats to write. Default all three: `json`, `sarif`, `html`. */
  formats?: ReportFormat[];
  /** Print a one-line summary at the end. Default true. */
  summary?: boolean;
  /**
   * Opt-in run analytics, same shape as the `analytics` section of a Clear A11Y config. With an
   * `endpoint`, one summary event (counts and finding ids, never URLs or page text) is sent to your
   * own server after the reports are written. Off by default; `DO_NOT_TRACK=1` always wins.
   */
  analytics?: z.input<typeof AnalyticsConfigSchema>;
  /**
   * The local scan index (RFC 0002), same shape as the `index` section of a Clear A11Y config:
   * each run with scans adds one line to `index.path` (default `.clear-a11y/index.jsonl`, relative
   * to the Playwright config's folder). `{ enabled: false }` keeps no index. Needs the `json` format.
   */
  index?: ClearA11yConfigInput['index'];
  /** Test seams for the analytics send. Not part of the documented options. */
  fetch?: ReportRunOptions['fetch'];
  env?: NodeJS.ProcessEnv;
}

/** One recorded title view in an attachment (`ScanPayload.titleViews`). */
const TitleViewSchema = z.object({
  url: z.string(),
  viewport: z.string(),
  title: z.string(),
  heading: z.string().optional(),
  contentKey: z.string().optional(),
});

/** The links one recorded page shows, in an attachment (`ScanPayload.pageLinks`). */
const PageLinksSchema = z.object({
  url: z.string(),
  links: z.array(z.object({ href: z.string(), text: z.string() })),
});

/** The control names one recorded page shows, in an attachment (`ScanPayload.controlNames`). */
const ControlNamesSchema = z.object({
  url: z.string(),
  names: z.array(z.string()),
});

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
  if (payload.version !== PAYLOAD_VERSION) return undefined;
  // The gap fields, title views, page links and control names are optional (older fixtures never wrote them). Each entry is kept when valid, so
  // one malformed entry costs only itself, not the other gaps or the scan.
  const valid = <T>(schema: z.ZodType<T>, items: unknown): T[] =>
    Array.isArray(items)
      ? items.flatMap((item) => {
          const parsed = schema.safeParse(item);
          return parsed.success ? [parsed.data] : [];
        })
      : [];
  const pages = valid(IncompletePageSchema, payload.incompletePages);
  const families = valid(OptInFamilySchema, payload.incompleteFamilies);
  const titleViews = valid(TitleViewSchema, payload.titleViews).map(
    ({ heading, contentKey, ...view }) => ({
      ...view,
      ...(heading ? { heading } : {}),
      ...(contentKey ? { contentKey } : {}),
    }),
  );
  const pageLinks = valid(PageLinksSchema, payload.pageLinks);
  const controlNames = valid(ControlNamesSchema, payload.controlNames);
  const {
    incompletePages: _p,
    incompleteFamilies: _f,
    titleViews: _t,
    pageLinks: _l,
    controlNames: _c,
    ...rest
  } = payload;
  return {
    ...rest,
    ...(pages.length ? { incompletePages: pages } : {}),
    ...(families.length ? { incompleteFamilies: families } : {}),
    ...(titleViews.length ? { titleViews } : {}),
    ...(pageLinks.length ? { pageLinks } : {}),
    ...(controlNames.length ? { controlNames } : {}),
  };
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
    ...incompletePagesField(merged.incompletePages),
    ...incompleteFamiliesField(merged.incompleteFamilies),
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
  private readonly analytics: AnalyticsConfig | undefined;
  private readonly index: ClearA11yConfig['index'] | undefined;
  /** The test project's root (the Playwright config's folder): where the scan index lives. */
  private rootDir = process.cwd();
  private startedAt = new Date().toISOString();

  constructor(private readonly options: ClearA11yReporterOptions = {}) {
    this.formats = parseFormats(options.formats ?? ['json', 'sarif', 'html']);
    this.outputDir = resolve(options.outputDir ?? 'clear-a11y-report');
    if (options.analytics) {
      const parsed = AnalyticsConfigSchema.safeParse(options.analytics);
      if (parsed.success) this.analytics = parsed.data;
      else
        process.stderr.write(
          `clear-a11y: analytics options ignored (${parsed.error.issues.map((i) => `${i.path.join('.') || 'analytics'}: ${i.message}`).join('; ')}).\n`,
        );
    }
    try {
      const index = resolveConfig({ index: options.index ?? {} }).index;
      if (index.enabled) this.index = index;
    } catch (err) {
      process.stderr.write(
        `clear-a11y: index options are not valid, so no scan index is written (${err instanceof Error ? err.message.split('\n')[0] : String(err)}).\n`,
      );
    }
  }

  onBegin(config: FullConfig): void {
    this.startedAt = new Date().toISOString();
    const base = config.configFile ? dirname(config.configFile) : config.rootDir;
    this.rootDir = base;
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
    // The fixture runs only the in-place engines by default, so a scanned page is not covered for
    // the rest: never claim page coverage, in the run event or in the scan index.
    const narrowed = 'engines';
    const written = await writeReports(result, this.outputDir, this.formats, {
      ...(this.index
        ? {
            index: {
              path: resolve(this.rootDir, this.index.path),
              entry: buildIndexEntry(result, {
                source: 'playwright',
                target: 'url',
                narrowed,
                optIn: [],
              }),
              onWarning: (line: string) => void process.stderr.write(`clear-a11y: ${line}\n`),
            },
          }
        : {}),
    });
    await reportRun({
      result,
      source: 'playwright',
      scope: 'partial',
      narrowed,
      target: 'url',
      analytics: this.analytics,
      gitDir: process.cwd(),
      warn: (line) => void process.stderr.write(line),
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      ...(this.options.env ? { env: this.options.env } : {}),
    });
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
