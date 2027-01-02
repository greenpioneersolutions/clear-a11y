import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  gotoAndSettle,
  silentLogger,
  startStaticServer,
  type Logger,
  type Page,
  type StaticServer,
} from '@clear-a11y/browser';
import {
  findingId,
  incompletePagesField,
  resolveConfig,
  summarize,
  type ClearA11yConfig,
  type Finding,
  type IncompletePage,
  type OptInFamily,
  type ResolvedFinding,
  type ScanError,
  type ScannedPage,
} from '@clear-a11y/core';
import { browserLinkSource, crawl } from '@clear-a11y/crawler';
import {
  assertLocalStorybookUrl,
  chooseRuntime,
  createDesignTokenLoader,
  fetchStoryIndex,
  linkHandlerSources,
  mapFindingsToSource,
  planDevServer,
  reactDebugSourceProbe,
  readStaticStoryIndex,
  repoTarget,
  resolveRepoConfig,
  resolveStoryFile,
  scanRepo as scanRepoStatic,
  selectStories,
  sourceAttributesProbe,
  startDevServer,
  storybookProjectDirs,
  storyExportLine,
  storyIframeUrl,
  type DesignTokenIndex,
  type FetchLike,
  type RepoConfig,
  type RepoConfigInput,
  type RepoDetection,
  type RepoScanResult,
  type ScanRepoOptions,
  type SourceHints,
  type StartDevServerOptions,
  type StorybookSource,
  type StoryIndexEntry,
} from '@clear-a11y/repo';
import { finalizeFindings } from './dedupe.js';
import { incompleteFamiliesField, incompleteFamiliesOf } from './incomplete-families.js';
import { scanRepoPdfs } from './repo-pdf.js';
import { crawlReachedLimit, forEachWithinBudget } from './runtime-budget.js';
import type { PdfValidator } from '@clear-a11y/engine-pdf';
import {
  createScanner,
  VERSION,
  type PageScanResult,
  type Scanner,
  type ScannerOptions,
} from './scan.js';

/** `s` without trailing slashes. A loop, not /\/+$/: that regex is quadratic on many slashes. */
function trimTrailingSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end--;
  return s.slice(0, end);
}

/** Engine name on scan errors from the runtime layer (Storybook, dev server). */
export const REPO_RUNTIME_ENGINE = 'repo-runtime';

export interface RepoScanOptions
  extends
    Omit<ScanRepoOptions, 'log'>,
    Pick<ScannerOptions, 'outDir' | 'only' | 'engines' | 'session' | 'artifacts' | 'states'> {
  log?: Logger;
  /** Test hooks for the dev-server layer. */
  devServer?: Pick<StartDevServerOptions, 'spawn' | 'onSpawn'>;
  /** Test hook for reading a running Storybook's index. */
  fetch?: FetchLike;
  /** Validator for the PDF layer (`engines.pdf`). Default: veraPDF as `config.pdf` describes. */
  pdfValidator?: PdfValidator;
}

export interface RepoRuntimeSummary {
  mode: 'storybook' | 'dev-server' | 'none';
  /** Where runtime pages came from: `repo:storybook-static/`, a Storybook URL or the dev server URL. */
  origin?: string;
  /** Stories scanned (Storybook mode). */
  stories?: number;
  /** True when `repo.maxStories` left some stories unscanned (Storybook mode). */
  storiesCapped?: boolean;
  /** True when the runtime time budget (`repo.runtimeTimeoutMs`) ran out before every story or page was scanned. */
  budgetExhausted?: boolean;
  /** True when the `--boot` dev-server crawl reached `crawl.maxPages`, so linked pages may be unchecked. */
  bootCrawlCapped?: boolean;
  /** True when the runtime layer threw partway through, so some stories or pages may be unscanned. */
  runtimeFailed?: boolean;
  /** True when a non-empty `repo.storyFilter` chose which stories to scan (Storybook mode). */
  storyFiltered?: boolean;
  /**
   * True when the static lint layer left source files out (`repo.maxFiles` or
   * `repo.maxFileBytes`). Kept here with the runtime gaps so every caller reads one summary.
   */
  lintTruncated?: boolean;
  /** Runtime pages scanned (stories or crawled pages). */
  pages: number;
  /** Runtime findings after dedupe. */
  findings: number;
  /** Why runtime scanning did not run (mode "none"), or how to enable it. */
  reason?: string;
  /** Informational notes (monorepo choice, port handling, Storybook preferred over --boot). */
  notes: string[];
}

export interface FullRepoScanResult extends RepoScanResult {
  runtime: RepoRuntimeSummary;
}

interface RuntimeOutput extends PageScanResult {
  notices: string[];
  targets: string[];
  /** Opt-in families the runtime scanners' engines did not finish (ADR 0026). */
  incompleteFamilies: OptInFamily[];
  /** Page views the runtime scanners' engines reported as not finished (ADR 0026). */
  incompletePages: IncompletePage[];
}

/** Waits until a Storybook story rendered into #storybook-root (or shows Storybook's error display). */
export async function waitForStory(page: Page, timeoutMs = 10_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const root = document.querySelector('#storybook-root') ?? document.querySelector('#root');
      return (
        document.body.classList.contains('sb-show-errordisplay') ||
        (!!root && root.childElementCount > 0)
      );
    },
    undefined,
    { timeout: timeoutMs },
  );
}

/** Same finding with a different page URL (and the stable id recomputed for it). */
function withPageUrl(f: Finding, url: string): Finding {
  if (url === f.page.url) return f;
  const moved = { ...f, page: { ...f.page, url } };
  return { ...moved, id: findingId(moved) };
}

/**
 * Reads source hints (Clear A11Y source attributes on the element or an ancestor, React debug
 * info) from a fresh copy of the page (default state), for findings that have no source yet.
 */
async function collectSourceHints(
  scanner: Scanner,
  url: string,
  findings: readonly Finding[],
  prepare?: (page: Page) => Promise<void>,
): Promise<Map<string, SourceHints>> {
  const hints = new Map<string, SourceHints>();
  const selectors = [
    ...new Set(
      // Elements of other states (an open dialog) usually exist, hidden, in the default page too.
      findings.filter((f) => !f.source).map((f) => f.target.selector),
    ),
  ].slice(0, 50);
  const viewport = scanner.config.viewports[0];
  if (!selectors.length || !viewport) return hints;
  const opened = await scanner.session.newPage(viewport);
  try {
    await gotoAndSettle(opened.page, url, scanner.config.timeoutMs);
    if (prepare) await prepare(opened.page).catch(() => undefined);
    for (const selector of selectors) {
      const el = opened.page.locator(selector).first();
      const attributes = await el
        .evaluate(sourceAttributesProbe, undefined, { timeout: 1_000 })
        .catch(() => null);
      const react = await el
        .evaluate(reactDebugSourceProbe, undefined, { timeout: 1_000 })
        .catch(() => null);
      if (attributes || react) hints.set(selector, { attributes, react });
    }
  } catch {
    /* hints are best effort */
  } finally {
    await opened.close().catch(() => undefined);
  }
  return hints;
}

/**
 * Runtime findings -> source: attributes / React debug info / literal search (S09), and the design
 * tokens behind contrast findings' colors, read once per repo scan (`designTokens`, #188).
 */
async function mapToSource(
  ctx: Pick<Context, 'root' | 'designTokens'>,
  scanner: Scanner,
  url: string,
  findings: readonly Finding[],
  prepare?: (page: Page) => Promise<void>,
): Promise<Finding[]> {
  if (!findings.length) return [];
  const hints = await collectSourceHints(scanner, url, findings, prepare);
  return mapFindingsToSource(findings, ctx.root, {
    hints: (f) => hints.get(f.target.selector),
    designTokens: ctx.designTokens,
  });
}

interface Context {
  root: string;
  options: RepoScanOptions;
  config: ClearA11yConfig;
  repoConfig: RepoConfig;
  detection: RepoDetection;
  log: Logger;
  out: RuntimeOutput;
  summary: RepoRuntimeSummary;
  /** The repo's design tokens, read on first use and shared by every page and story. */
  designTokens: () => Promise<DesignTokenIndex>;
}

const scannerOptions = (ctx: Context, extra: Partial<ScannerOptions> = {}): ScannerOptions => ({
  config: ctx.options.config,
  outDir: ctx.options.outDir,
  only: ctx.options.only,
  engines: ctx.options.engines,
  session: ctx.options.session,
  artifacts: ctx.options.artifacts,
  states: ctx.options.states,
  log: ctx.log,
  ...extra,
});

/** Gives story findings without a mapped location the story file (and the story's export line). */
async function storyFallback(
  ctx: Context,
  story: StoryIndexEntry,
  source: StorybookSource,
): Promise<(f: Finding) => Finding> {
  const file = await resolveStoryFile(
    ctx.root,
    story.importPath,
    storybookProjectDirs(ctx.detection, source),
  );
  if (!file) return (f) => f;
  const text = await readFile(join(ctx.root, file), 'utf-8').catch(() => '');
  const line = storyExportLine(text, story.name) ?? 1;
  return (f) =>
    f.source
      ? f
      : {
          ...f,
          source: { file, line, component: story.title },
          evidence: {
            ...f.evidence,
            data: {
              ...f.evidence.data,
              sourceMatch: { strategy: 'story-file', confidence: 0.5, story: story.id },
            },
          },
        };
}

async function scanStorybook(ctx: Context, source: StorybookSource): Promise<void> {
  const { root, repoConfig, out, summary, log } = ctx;
  const index =
    source.kind === 'static'
      ? await readStaticStoryIndex(root, source.dir)
      : await fetchStoryIndex(source.url, { fetch: ctx.options.fetch });
  const selection = selectStories(index.entries, {
    filter: repoConfig.storyFilter,
    max: repoConfig.maxStories,
  });
  if (repoConfig.storyFilter.length) summary.storyFiltered = true;
  if (index.invalid)
    out.notices.push(
      `${index.invalid} Storybook index entries were not understood and were skipped.`,
    );
  if (selection.truncated) summary.storiesCapped = true;
  if (selection.truncated)
    out.notices.push(
      `Scanned the first ${selection.stories.length} of ${selection.stories.length + selection.truncated} stories (repo.maxStories); raise it or narrow repo.storyFilter.`,
    );
  if (!selection.stories.length) {
    out.notices.push('The Storybook index has no stories to scan (after repo.storyFilter).');
    return;
  }

  let server: StaticServer | undefined;
  let base: string;
  if (source.kind === 'static') {
    server = await startStaticServer({ root: join(root, source.dir) });
    base = server.url('/');
  } else base = assertLocalStorybookUrl(source.url);
  // A built Storybook is served on a random port: report its pages repo-relative so finding ids
  // stay stable across runs (repo:storybook-static/iframe.html?id=...).
  const stableBase = source.kind === 'static' ? `repo:${trimTrailingSlashes(source.dir)}/` : base;
  const rebase = (url: string) =>
    url.startsWith(base) ? stableBase + url.slice(base.length) : url;
  summary.origin = stableBase;
  out.targets.push(stableBase);

  const failedToRender = new Set<string>();
  const prepare = async (page: Page) => {
    await waitForStory(page, Math.min(ctx.config.timeoutMs, 10_000));
    if (await page.evaluate(() => document.body.classList.contains('sb-show-errordisplay')))
      failedToRender.add(page.url());
  };
  const deadline = Date.now() + repoConfig.runtimeTimeoutMs;
  let scanner: Scanner | undefined;
  try {
    const open = await createScanner(scannerOptions(ctx, { prepare }));
    scanner = open;
    const run = await forEachWithinBudget(selection.stories, deadline, async (story) => {
      const url = storyIframeUrl(base, story.id);
      log.info(`scanning story ${story.id}`);
      const r = await open.scanUrl(url);
      const fallback = await storyFallback(ctx, story, source);
      const mapped = (await mapToSource(ctx, open, url, r.findings, prepare)).map(fallback);
      out.findings.push(...mapped.map((f) => withPageUrl(f, rebase(f.page.url))));
      out.pages.push(...r.pages.map((p): ScannedPage => ({ ...p, url: rebase(p.url) })));
      out.errors.push(...r.errors.map((e): ScanError => ({ ...e, url: rebase(e.url) })));
      out.incompletePages.push(
        ...(r.incompletePages ?? []).map((p): IncompletePage => ({ ...p, url: rebase(p.url) })),
      );
      out.resolved?.push(
        ...(r.resolved ?? []).map((x): ResolvedFinding => ({
          finding: withPageUrl(x.finding, rebase(x.finding.page.url)),
          resolvedBy: {
            ...x.resolvedBy,
            page: { ...x.resolvedBy.page, url: rebase(x.resolvedBy.page.url) },
          },
        })),
      );
      if (failedToRender.has(url))
        out.errors.push({
          url: rebase(url),
          state: 'default',
          viewport: ctx.config.viewports[0]?.name ?? 'desktop',
          engine: REPO_RUNTIME_ENGINE,
          message: `story "${story.title} / ${story.name}" did not render (Storybook error display)`,
        });
    });
    if (run.exhausted) {
      summary.budgetExhausted = true;
      out.notices.push(
        `Runtime time budget used up (repo.runtimeTimeoutMs): ${selection.stories.length - run.done} stories were not scanned.`,
      );
    }
    summary.stories = run.done;
  } finally {
    // Engine hooks are cumulative for the scanner: read them once, also after a failure.
    if (scanner)
      out.incompleteFamilies.push(...incompleteFamiliesOf(scanner.engines, { errors: [] }));
    await scanner?.close();
    await server?.close();
  }
}

async function scanDevServer(ctx: Context): Promise<void> {
  const { root, repoConfig, out, summary, log, config } = ctx;
  const plan = await planDevServer(root, ctx.detection, { script: repoConfig.bootScript });
  summary.notes.push(...plan.notes);
  const server = await startDevServer(root, plan, {
    timeoutMs: repoConfig.bootTimeoutMs,
    log,
    ...ctx.options.devServer,
  });
  let scanner: Scanner | undefined;
  try {
    summary.origin = server.url;
    out.targets.push(server.url);
    const open = await createScanner(scannerOptions(ctx));
    scanner = open;
    const urls = await crawl(
      {
        start: [server.url],
        maxPages: config.crawl.maxPages,
        sameOrigin: true,
        include: config.crawl.include,
        exclude: config.crawl.exclude,
      },
      browserLinkSource(open.session, config.timeoutMs),
    );
    if (crawlReachedLimit(urls.length, config.crawl.maxPages)) summary.bootCrawlCapped = true;
    const deadline = Date.now() + repoConfig.runtimeTimeoutMs;
    const run = await forEachWithinBudget(urls, deadline, async (url) => {
      log.info(`scanning ${url}`);
      const r = await open.scanUrl(url);
      out.findings.push(...(await mapToSource(ctx, open, url, r.findings)));
      out.pages.push(...r.pages);
      out.errors.push(...r.errors);
      out.resolved?.push(...(r.resolved ?? []));
      out.incompletePages.push(...(r.incompletePages ?? []));
    });
    if (run.exhausted) {
      summary.budgetExhausted = true;
      out.notices.push(
        `Runtime time budget used up (repo.runtimeTimeoutMs): ${urls.length - run.done} pages were not scanned.`,
      );
    }
  } finally {
    // Engine hooks are cumulative for the scanner: read them once, also after a failure.
    if (scanner)
      out.incompleteFamilies.push(...incompleteFamiliesOf(scanner.engines, { errors: [] }));
    await scanner?.close().catch(() => undefined);
    // Always end the dev server's whole process tree, also after errors and timeouts.
    await server.stop();
  }
}

/**
 * Scans a source repo with every layer that applies: static lint (S09), then the runtime layer.
 * Runtime is a built Storybook (or a running local one via `repo.storybookUrl`), each story
 * scanned with the full engine set; or, only when the user opted in with `repo.boot`, the app's
 * dev server started from its package.json and crawled like a site. Returns one ScanResult.
 */
export async function scanRepo(options: RepoScanOptions): Promise<FullRepoScanResult> {
  const log = options.log ?? silentLogger;
  const root = resolve(options.path);
  const staticScan = await scanRepoStatic({
    ...options,
    toolVersion: options.toolVersion ?? VERSION,
    log,
  });
  const repoConfig = resolveRepoConfig({
    ...((options.config?.repo as RepoConfigInput | undefined) ?? {}),
    ...options.repo,
  });
  const plan = chooseRuntime(staticScan.detection, repoConfig);
  const out: RuntimeOutput = {
    findings: [],
    pages: [],
    errors: [],
    resolved: [],
    notices: [],
    targets: [],
    incompleteFamilies: [],
    incompletePages: [],
  };
  const summary: RepoRuntimeSummary = {
    mode: plan.mode,
    pages: 0,
    findings: 0,
    notes: plan.mode === 'none' ? [] : [...plan.notes],
    ...(plan.mode === 'none' ? { reason: plan.reason } : {}),
    ...(staticScan.lintTruncated ? { lintTruncated: true } : {}),
  };
  const ctx: Context = {
    root,
    options,
    config: resolveConfig(options.config),
    repoConfig,
    detection: staticScan.detection,
    log,
    out,
    summary,
    designTokens: createDesignTokenLoader(root),
  };
  try {
    if (plan.mode === 'storybook') await scanStorybook(ctx, plan.source);
    else if (plan.mode === 'dev-server') await scanDevServer(ctx);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn('runtime layer failed', { message });
    summary.runtimeFailed = true;
    out.notices.push(message);
  }
  for (const n of out.notices) log.warn(n);

  const runtimeFindings = finalizeFindings(out.findings);
  summary.pages = new Set(out.pages.map((p) => p.url)).size;
  summary.findings = runtimeFindings.length;
  // PDF layer (opt-in): PDFs kept in the repo, validated with veraPDF.
  const pdfOn = options.only?.length ? options.only.includes('pdf') : ctx.config.engines.pdf;
  const pdf = pdfOn
    ? await scanRepoPdfs(root, ctx.config, repoConfig, log, options.pdfValidator)
    : undefined;
  for (const n of pdf?.notices ?? []) log.warn(n);
  out.pages.push(...(pdf?.pages ?? []));
  // A runtime 3.2.1/3.2.2 finding and the repo rule's handler on the same element become one
  // finding with the handler line as its source (#397).
  const findings = finalizeFindings([
    ...linkHandlerSources([...staticScan.result.findings, ...runtimeFindings]),
    ...(pdf?.findings ?? []),
  ]);
  const target = repoTarget(root);
  const errors: ScanError[] = [
    ...staticScan.result.errors,
    ...out.errors,
    ...out.notices.map((message): ScanError => ({
      url: target,
      state: 'runtime',
      viewport: 'none',
      engine: REPO_RUNTIME_ENGINE,
      message,
    })),
  ];
  // Runtime engines' gaps, the PDF layer's unchecked PDFs and failed or unfinished opt-in engines
  // (ADR 0026).
  const incompleteFamilies = incompleteFamiliesOf(
    [],
    { errors, incompletePages: out.incompletePages },
    [...out.incompleteFamilies, ...(pdf?.incomplete ? (['pdf'] as const) : [])],
  );
  return {
    detection: staticScan.detection,
    notices: [...staticScan.notices, ...out.notices, ...(pdf?.notices ?? [])],
    lintTruncated: staticScan.lintTruncated,
    runtime: summary,
    result: {
      ...staticScan.result,
      finishedAt: new Date().toISOString(),
      targets: [...staticScan.result.targets, ...out.targets],
      pages: [...staticScan.result.pages, ...out.pages],
      findings,
      errors,
      summary: summarize(findings, out.resolved),
      resolved: out.resolved ?? [],
      ...incompleteFamiliesField(incompleteFamilies),
      ...incompletePagesField(out.incompletePages),
    },
  };
}
