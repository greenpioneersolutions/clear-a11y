import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { ArtifactSink, Page } from '@clear-a11y/browser';
import { checkedRecords, stableHash, type Finding, type Tier } from '@clear-a11y/core';
import { readPageLinks, TitleRecorder, type PageLink, type TitleStep } from '@clear-a11y/crawler';
import { checkStatusMessages } from '@clear-a11y/engine-at';
import { parseScanResult } from '@clear-a11y/reporter';
import {
  incompleteFamiliesField,
  pageKey,
  scanLivePage,
  staleTitleFindings,
  titleChecksSelected,
  titleViewsOfSteps,
  viewportOf,
  type LivePageScanResult,
  type PageControlNames,
  type PageLinksView,
} from '@clear-a11y/runner';
import {
  ATTACHMENT_CONTENT_TYPE,
  ATTACHMENT_NAME,
  describeFailures,
  emptyPayload,
  failingFindings,
  type ScanPayload,
} from './merge.js';
import { scanConfig, type ResolvedA11yOptions } from './options.js';
import type { A11yStatusOptions, A11yStatusResult } from './status.js';

/** Options for one `a11y.scan()` call; each overrides the fixture option of the same name. */
export interface A11yScanOptions {
  /** Name of the page's current state in findings, e.g. "cart-open". Default "default". */
  state?: string;
  interactive?: boolean;
  engines?: string[];
  failOn?: Tier | 'off';
  /** Scan another page of the test (a popup) instead of the `page` fixture. */
  page?: Page;
}

export interface A11yScanResult {
  url: string;
  state: string;
  /** Every finding of this scan, at every tier. */
  findings: Finding[];
  /** The findings that fail the test: at or above `failOn` and not in the baseline. */
  failing: Finding[];
  /** Engines that could not finish (they never fail the test). */
  errors: LivePageScanResult['errors'];
}

/** The `a11y` fixture. */
export interface A11y {
  /** Scans the page now, in its current state, and records the result for the report. */
  scan(options?: A11yScanOptions): Promise<A11yScanResult>;
  /**
   * Runs `action` (a click, typing, a submit handled by the page) and checks status messages
   * around it (WCAG 4.1.3): what a screen reader would announce, and visible messages nothing
   * announced. Findings are recorded for the report like a scan's. Only reads the page.
   */
  status(action: () => Promise<unknown>, options?: A11yStatusOptions): Promise<A11yStatusResult>;
  /** Every finding recorded in this test so far, deduplicated by id. */
  findings(): Finding[];
  /** Waits until automatic scans that are queued or running have finished. */
  settled(): Promise<void>;
  /** The resolved options in effect for this test. */
  readonly options: Readonly<ResolvedA11yOptions>;
}

/** The parts of Playwright's TestInfo the session uses. */
export interface TestInfoLike {
  config: { configFile?: string; rootDir: string };
  attach(name: string, options: { body: string; contentType: string }): Promise<void>;
}

const baselines = new Map<string, Set<string>>();

/** Finding ids in a previous report.json, read once per worker. */
export function readBaseline(path: string): Set<string> {
  let ids = baselines.get(path);
  if (!ids) {
    let text: string;
    try {
      text = readFileSync(path, 'utf-8');
    } catch {
      throw new Error(`Clear A11Y baseline not found: ${path}`);
    }
    ids = new Set(parseScanResult(text).findings.map((f) => f.id));
    baselines.set(path, ids);
  }
  return ids;
}

/** Keeps screenshot crops in memory under report-relative paths; the reporter writes them. */
export function payloadArtifactSink(files: Record<string, string>): ArtifactSink {
  return {
    async save(name, data, ext = 'png') {
      const safe = name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) || 'artifact';
      const base64 = Buffer.from(data).toString('base64');
      const path = `artifacts/${safe}-${stableHash(base64).slice(0, 8)}.${ext}`;
      files[path] = base64;
      return path;
    },
  };
}

/**
 * Reads the links a page shows, once per page (`pageKey`), into `log` (2.4.2, #203 lead 2). The
 * reporter gives each page the text of links on the other pages of the run that point at it, as
 * evidence for its title (`incomingLinkTitlePass`). A read the test overtook (it navigated or
 * changed route meanwhile) is dropped: those links belong to another view. Read-only.
 */
export async function recordPageLinks(
  log: Map<string, PageLinksView>,
  page: Pick<Page, 'url'>,
  url: string,
  isCurrent: () => boolean,
  read: () => Promise<PageLink[]>,
): Promise<void> {
  const key = pageKey(url);
  if (log.has(key)) return;
  const links = await read().catch(() => undefined);
  if (!links || !isCurrent() || pageKey(page.url()) !== key) return;
  log.set(key, { url, links });
}

/**
 * Keeps the control names an interactive scan read (`LivePageScanResult.controlNames`), once per
 * page (`pageKey`): the first read of a page wins, as the CLI reads each page once (2.4.1, #206).
 * The reporter compares each `keyboard/skip-link-missing` block with every test's pages
 * (`repeatedBlockPass`). Pure apart from `log`.
 */
export function recordControlNames(
  log: Map<string, PageControlNames>,
  views: readonly PageControlNames[] | undefined,
): void {
  for (const view of views ?? []) {
    const key = pageKey(view.url);
    if (!log.has(key)) log.set(key, view);
  }
}

const scannable = (url: string) => /^(https?|file):/.test(url);
const withoutHash = (url: string) => url.split('#')[0] ?? url;

/**
 * One test's accessibility session for its `page`: runs scans one at a time, scans automatically
 * when asked to, and at the end attaches everything for the reporter and fails the test on new
 * findings at or above `failOn`.
 */
export class A11ySession {
  readonly api: A11y;
  private readonly payload: ScanPayload = emptyPayload();
  private readonly baseline: Set<string>;
  private queue: Promise<unknown> = Promise.resolve();
  /** Finding ids a failing matcher already reported, so the end of the test doesn't repeat them. */
  private readonly asserted = new Set<string>();
  private readonly autoScanned = new Set<string>();
  private navigations = 0;
  private stopListening: () => void = () => undefined;
  /** Title steps per page the test scanned (the test's page, popups), for the 2.4.2 title checks. */
  private readonly titles = new Map<Page, TitleRecorder>();
  /** The links of each page the test's title steps went through, by `pageKey`. */
  private readonly links = new Map<string, PageLinksView>();
  /** The control names of each page an interactive keyboard scan read, by `pageKey`. */
  private readonly controls = new Map<string, PageControlNames>();

  constructor(
    private readonly page: Page,
    readonly options: ResolvedA11yOptions,
    private readonly testInfo: TestInfoLike,
  ) {
    const base = options.baseline;
    this.baseline = base
      ? readBaseline(
          isAbsolute(base)
            ? base
            : resolve(
                testInfo.config.configFile
                  ? dirname(testInfo.config.configFile)
                  : testInfo.config.rootDir,
                base,
              ),
        )
      : new Set();
    this.api = {
      scan: (o) => this.scan(o),
      status: (action, o) => this.status(action, o),
      findings: () => [...new Map(this.payload.findings.map((f) => [f.id, f])).values()],
      settled: async () => {
        // A scan can queue behind another; wait until the queue stops growing.
        let last: Promise<unknown> | undefined;
        while (last !== this.queue) {
          last = this.queue;
          await last;
        }
      },
      options,
    };
  }

  /** Starts automatic scanning after navigations when `autoScan` is `navigation`. */
  start(): void {
    if (this.options.autoScan !== 'navigation') return;
    const onNavigated = (frame: ReturnType<Page['mainFrame']>) => {
      if (frame !== this.page.mainFrame()) return;
      this.navigations++;
      this.scheduleAutoScan(this.navigations);
    };
    this.page.on('framenavigated', onNavigated);
    this.stopListening = () => this.page.off('framenavigated', onNavigated);
  }

  scan(options: A11yScanOptions = {}): Promise<A11yScanResult> {
    const run = this.queue.then(() => this.runScan(options));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * Status check around one action of the test (4.1.3), with engine-at's recorder: waits for
   * scans in progress first, so nothing else changes the page while it listens.
   */
  async status(
    action: () => Promise<unknown>,
    options: A11yStatusOptions = {},
  ): Promise<A11yStatusResult> {
    await this.api.settled();
    const page = options.page ?? this.page;
    const state = options.state ?? 'default';
    const url = page.url();
    const viewport = await viewportOf(page);
    const trigger = options.trigger ? await options.trigger.elementHandle() : null;
    let check;
    try {
      check = await checkStatusMessages(page, { url, state, viewport }, action, {
        trigger,
        ...(options.action ? { kind: options.action } : {}),
        ...(options.lateMs !== undefined ? { lateMs: options.lateMs } : {}),
      });
    } finally {
      await trigger?.dispose().catch(() => undefined);
    }
    if (!check.leftPage) {
      this.payload.pages.push({ url, viewport: viewport.name, states: [state] });
      this.payload.findings.push(...check.findings);
      this.payload.known.push(
        ...check.findings.filter((f) => this.baseline.has(f.id)).map((f) => f.id),
      );
    }
    return {
      url,
      state,
      leftPage: check.leftPage,
      announcements: check.heard,
      unannounced: check.unannounced,
      findings: check.findings,
      failing: this.failing(check.findings, options.failOn ?? this.options.failOn),
    };
  }

  /** Marks findings a failing matcher reported (the test already failed on them). */
  markAsserted(findings: readonly Finding[]): void {
    for (const f of findings) this.asserted.add(f.id);
  }

  failing(findings: readonly Finding[], failOn = this.options.failOn): Finding[] {
    return failingFindings(findings, failOn, this.baseline);
  }

  /**
   * Ends the session: waits for scans in progress, runs the end-of-test scan, attaches the
   * results, and throws when new findings at or above `failOn` were found.
   */
  async finish(): Promise<void> {
    this.stopListening();
    await this.queue;
    if (this.options.autoScan === 'end' && !this.page.isClosed() && scannable(this.page.url())) {
      await this.scan().catch(() => undefined);
    }
    await this.queue;
    const steps: TitleStep[] = [...this.titles.values()].flatMap((r) => r.steps());
    if (steps.length) this.payload.titleViews = titleViewsOfSteps(steps);
    if (this.links.size) this.payload.pageLinks = [...this.links.values()];
    if (this.controls.size) this.payload.controlNames = [...this.controls.values()];
    if (this.payload.pages.length) {
      await this.testInfo.attach(ATTACHMENT_NAME, {
        body: JSON.stringify(this.payload),
        contentType: ATTACHMENT_CONTENT_TYPE,
      });
    }
    const failOn = this.options.failOn;
    const failing = this.failing(this.api.findings()).filter((f) => !this.asserted.has(f.id));
    if (failOn !== 'off' && failing.length) throw new Error(describeFailures(failing, failOn));
  }

  private scheduleAutoScan(navigation: number): void {
    const run = this.queue.then(async () => {
      if (navigation !== this.navigations || this.page.isClosed()) return;
      await this.page.waitForLoadState('load', { timeout: 10_000 }).catch(() => undefined);
      if (navigation !== this.navigations || this.page.isClosed()) return;
      const url = this.page.url();
      if (!scannable(url)) return;
      if (this.autoScanned.has(withoutHash(url))) {
        // Not scanned again, but a return visit or a hash route is still a step of the flow.
        await this.recordTitle(this.page, {}, navigation);
        return;
      }
      this.autoScanned.add(withoutHash(url));
      await this.runScan({}, navigation);
    });
    this.queue = run.catch(() => undefined);
  }

  private async runScan(options: A11yScanOptions, navigation?: number): Promise<A11yScanResult> {
    const page = options.page ?? this.page;
    const engines = options.engines ?? this.options.engines;
    const result = await scanLivePage(page, {
      config: scanConfig(this.options),
      interactive: options.interactive ?? this.options.interactive,
      ...(engines ? { only: engines } : {}),
      ...(options.state ? { state: options.state } : {}),
      artifacts: payloadArtifactSink(this.payload.artifacts),
    });
    // An automatic scan the test overtook (it navigated again mid-scan) keeps what finished;
    // engines cut off by the navigation are not errors in the site.
    const overtaken = navigation !== undefined && navigation !== this.navigations;
    this.payload.findings.push(...result.findings);
    this.payload.pages.push(...result.pages);
    if (!overtaken) this.payload.errors.push(...result.errors);
    this.payload.resolved.push(...(result.resolved ?? []));
    this.payload.checked.push(...checkedRecords(result.passes ?? []));
    // Read on the interactive scan's own fresh load, so a test that moved on doesn't change them.
    recordControlNames(this.controls, result.controlNames);
    if (result.incompletePages?.length)
      (this.payload.incompletePages ??= []).push(...result.incompletePages);
    if (result.incompleteFamilies?.length)
      this.payload.incompleteFamilies = incompleteFamiliesField([
        ...(this.payload.incompleteFamilies ?? []),
        ...result.incompleteFamilies,
      ]).incompleteFamilies;
    this.payload.known.push(
      ...result.findings.filter((f) => this.baseline.has(f.id)).map((f) => f.id),
    );
    // The title of this view, read after the scan, which gave a client-side route time to set it.
    const titles = overtaken ? [] : await this.recordTitle(page, options, navigation);
    const findings = [...result.findings, ...titles];
    return {
      url: result.url,
      state: result.state,
      findings,
      failing: this.failing(findings, options.failOn ?? this.options.failOn),
      errors: result.errors,
    };
  }

  /**
   * Records the page's title as a step of the test's flow (2.4.2), when engine-at is part of the
   * scan, and the first time a page is recorded, the links it shows (`recordPageLinks`). A
   * client-side route change from the step before that kept the old title is recorded as
   * `at/page-title-route-unchanged`, and returned. Read-only: it never changes the test's page.
   */
  private async recordTitle(
    page: Page,
    options: Pick<A11yScanOptions, 'engines' | 'state'>,
    navigation?: number,
  ): Promise<Finding[]> {
    const engines = options.engines ?? this.options.engines;
    const toggles = (this.options.config.engines ?? {}) as { at?: boolean };
    if (!titleChecksSelected(toggles, engines) || page.isClosed()) return [];
    let recorder = this.titles.get(page);
    if (!recorder) this.titles.set(page, (recorder = new TitleRecorder()));
    const before = recorder.steps().at(-1);
    const viewport = await viewportOf(page).catch(() => undefined);
    if (!viewport) return [];
    const isCurrent = () =>
      !page.isClosed() && (navigation === undefined || navigation === this.navigations);
    const step = await recorder.record(page, {
      viewport: viewport.name,
      ...(options.state ? { state: options.state } : {}),
      isCurrent,
    });
    if (step)
      await recordPageLinks(this.links, page, step.url, isCurrent, () => readPageLinks(page));
    const stale = before && step ? staleTitleFindings([before, step]) : [];
    this.payload.findings.push(...stale);
    this.payload.known.push(...stale.filter((f) => this.baseline.has(f.id)).map((f) => f.id));
    return stale;
  }
}
