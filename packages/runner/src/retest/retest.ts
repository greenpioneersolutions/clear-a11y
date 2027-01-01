import { existsSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import {
  gotoAndSettle,
  silentLogger,
  VIEWPORTS,
  type Engine,
  type PageContext,
} from '@clear-a11y/browser';
import {
  countRetestStatuses,
  decideRetestStatus,
  engineStoppedOn,
  findingsOnElement,
  isColorSchemeState,
  matchSourceFindings,
  newFindingIds,
  resolveConfig,
  ViewportSchema,
  type ClearA11yConfig,
  type Finding,
  type FixVerification,
  type PreviousReportRef,
  type RetestFacts,
  type RetestItem,
  type ScannedPage,
  type ScanResult,
  type Viewport,
} from '@clear-a11y/core';
import { nativeEngines } from '../app/engines.js';
import { scanApp, type AppScanOptions } from '../app/scan-app.js';
import { assertLandedOnTarget } from '../egress.js';
import { createEngines } from '../engines.js';
import { RUNNER_ENGINE } from '../page-titles.js';
import { scanRepo, type RepoScanOptions } from '../repo.js';
import { routeTitleCheckEnabled } from '../route-titles.js';
import { allRules } from '../rules.js';
import {
  collectScan,
  createScanner,
  plannedUrls,
  toScanResult,
  VERSION,
  type ScanOptions,
  type ScannerOptions,
} from '../scan.js';
import { appRetestFacts, createAppElementIndex } from './app.js';
import { foldedInto } from './folded.js';
import { locateElement, type Location } from './locate.js';
import { FIX_VERIFIERS, type FixVerifier } from './verifiers.js';

export interface RetestOptions extends ScannerOptions, Pick<ScanOptions, 'onProgress' | 'signal'> {
  /** The previous report (a parsed report.json). */
  previous: ScanResult;
  /** File name of the previous report, recorded in the new report (a path is reduced to its name). */
  previousFile: string;
  /** Manual findings from a guided-review export, retested too. */
  review?: { file: string; findings: readonly Finding[] };
  /**
   * `scan --previous`: scan these targets (with the config's viewports and crawling) and compare.
   * Without it, retest re-opens exactly the pages and viewports of the previous report.
   */
  targets?: readonly string[];
  /** Repo reports: where the repo is now. Default: the path recorded in the previous report. */
  repoPath?: string;
  /** Extra options for repo retests (Storybook, dev server). */
  repo?: Pick<RepoScanOptions, 'repo' | 'devServer' | 'fetch'>;
  /** Fix checks per rule. Default: `FIX_VERIFIERS`. */
  verifiers?: readonly FixVerifier[];
  /**
   * App reports: how to scan the app again (its `config.native` names the app, platform and
   * screens). App reports are refused without it. `config` above is not used for app retests.
   */
  app?: AppScanOptions;
}

const REPO_PREFIX = 'repo:';
const isRepoFinding = (f: Finding) => f.page.url.startsWith(REPO_PREFIX);
const unique = <T>(xs: Iterable<T>): T[] => [...new Set(xs)];
const pageKey = (url: string, state: string, viewport: string) =>
  JSON.stringify([url, state, viewport]);

/** "desktop" | "mobile" | "reflow" | "1024x768" | a name from the config -> Viewport. */
export function viewportByName(
  name: string,
  configured: readonly Viewport[],
): Viewport | undefined {
  const fromConfig = configured.find((v) => v.name === name);
  if (fromConfig) return fromConfig;
  const named = (VIEWPORTS as Record<string, Viewport>)[name];
  if (named) return { ...named };
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(name);
  return m ? ViewportSchema.parse({ name, width: Number(m[1]), height: Number(m[2]) }) : undefined;
}

/** Engine names that ran (`engine-keyboard`...). AI judges report as `ai-*`, personas as `persona-*`. */
function engineRan(engine: string, ran: readonly string[]): boolean {
  if (ran.includes(engine)) return true;
  if (engine.startsWith('ai-')) return ran.some((n) => n === 'ai' || n.startsWith('ai-'));
  if (engine.startsWith('persona-')) return ran.some((n) => n.startsWith('persona'));
  return false;
}

/**
 * The engine facts for retesting `f`: its engine ran (`ran`) and finished on `f`'s page, state
 * and viewport in this scan. When an engine error or an `incompletePages` entry (time budget, cap
 * or other gap) covers `f` (core `engineStoppedOn`, ADR 0026), the engine did not really look
 * again, so the finding is `not-verifiable`, never fixed by its absence.
 */
export function retestEngineFacts(
  f: Finding,
  ran: readonly string[],
  scanned: Pick<ScanResult, 'errors' | 'incompletePages'>,
): Pick<RetestFacts, 'engineRan' | 'engineStopped'> {
  if (!engineRan(f.engine, ran)) return { engineRan: false };
  const stopped = engineStoppedOn(scanned, f);
  return stopped ? { engineRan: false, engineStopped: stopped } : { engineRan: true };
}

/**
 * Splits review-export findings into ones an automated rule can re-check (the tester logged a
 * known rule id; the engine is taken from the rule) and manual-only ones.
 */
export function splitManual(findings: readonly Finding[]): {
  automated: Finding[];
  manualOnly: Finding[];
} {
  const rules = new Map(allRules().map((r) => [r.id, r.engine]));
  const automated: Finding[] = [];
  const manualOnly: Finding[] = [];
  for (const f of findings) {
    const engine = rules.get(f.ruleId) ?? (f.ruleId.startsWith('static/') ? 'engine-static' : '');
    if (engine) automated.push({ ...f, engine });
    else manualOnly.push(f);
  }
  return { automated, manualOnly };
}

function previousRef(options: RetestOptions): PreviousReportRef {
  const p = options.previous;
  return {
    file: basename(options.previousFile),
    startedAt: p.startedAt,
    finishedAt: p.finishedAt,
    tool: p.tool,
    findings: p.findings.length,
    ...(options.review
      ? { review: basename(options.review.file), manualFindings: options.review.findings.length }
      : {}),
  };
}

function item(previous: Finding, facts: RetestFacts, extra: Partial<RetestItem> = {}): RetestItem {
  const decision = decideRetestStatus(previous, facts);
  const current =
    decision.status === 'still-open'
      ? facts.sameRule
      : decision.status === 'changed'
        ? facts.otherRules
        : [];
  return {
    previous,
    status: decision.status,
    locatedBy: facts.locatedBy,
    currentFindingIds: current.map((f) => f.id),
    checks: facts.verification?.checks ?? [],
    note: decision.note,
    ...(decision.question ? { question: decision.question } : {}),
    ...extra,
  };
}

const manualItem = (f: Finding): RetestItem =>
  item(
    f,
    {
      manualOnly: true,
      engineRan: false,
      stateReached: false,
      locatedBy: 'none',
      sameRule: [],
      otherRules: [],
    },
    { manual: true },
  );

/**
 * Retests a previous report: re-opens its pages, states and viewports (or re-scans the repo),
 * finds each finding's element again, re-runs the rules plus the checks that prove the
 * recommended fix, and gives every previous finding a status (ADR 0016). Needs no AI and keeps no
 * state: the returned ScanResult is a normal scan of the pages with a `retest` block added.
 */
/** Why an app report is refused without app scan settings: retest needs the screens' deep links. */
export const APP_RETEST_MESSAGE =
  'Retesting an app report scans the app again, which needs its deep links: run clear-a11y scan app://<appId> --screen <deep link> ... --previous <report.json> with the same screens as the earlier scan.';

/** True when a report comes from a native app scan (its pages are app://<appId>/<screen>). */
export function isAppScanResult(result: Pick<ScanResult, 'pages' | 'findings'>): boolean {
  return [...result.pages.map((p) => p.url), ...result.findings.map((f) => f.page.url)].some((u) =>
    /^app:\/\//i.test(u),
  );
}

export async function retest(options: RetestOptions): Promise<ScanResult> {
  const { previous } = options;
  const appReport = isAppScanResult(previous);
  if (appReport && !options.app) throw new Error(APP_RETEST_MESSAGE);
  const review = splitManual(options.review?.findings ?? []);
  const reviewed = new Set([...review.automated, ...review.manualOnly].map((f) => f.id));
  const checkable = [...previous.findings.filter((f) => !reviewed.has(f.id)), ...review.automated];
  const repoTarget = previous.targets.find((t) => t.startsWith(REPO_PREFIX));
  const outcome =
    appReport && options.app
      ? await retestApp(options, options.app, checkable)
      : repoTarget && !options.targets?.length
        ? await retestRepo(options, checkable, repoTarget)
        : await retestSite(options, checkable);
  const items = [...outcome.items, ...review.manualOnly.map(manualItem)];
  for (const i of items) if (reviewed.has(i.previous.id)) i.manual = true;
  return {
    ...outcome.result,
    retest: {
      previous: previousRef(options),
      counts: countRetestStatuses(items),
      items,
      newFindingIds: newFindingIds(
        [...previous.findings, ...(options.review?.findings ?? [])],
        outcome.result.findings,
        items,
      ),
    },
  };
}

interface Outcome {
  result: ScanResult;
  items: RetestItem[];
}

/**
 * Whether a site retest scans the dark colour scheme again (#504): when the earlier report has a
 * page view or finding in a colour-scheme state (`color-scheme:dark`), so each dark finding is
 * looked for where it was found, whatever the config says.
 */
export function previousUsedDarkScheme(
  pages: readonly Pick<ScannedPage, 'states'>[],
  findings: readonly Pick<Finding, 'page'>[],
): boolean {
  return (
    pages.some((p) => p.states.some(isColorSchemeState)) ||
    findings.some((f) => isColorSchemeState(f.page.state))
  );
}

/** Viewport of documents that are not web pages (PDFs): engines check them from linking pages. */
const DOCUMENT_VIEWPORT = 'none';

/**
 * The web pages and viewports a site retest re-opens. Repo files are retested by the repo scan;
 * documents such as PDFs (viewport `none`) are never opened in the browser: the pages that link
 * them are re-scanned, and the PDF engine checks them again from there.
 */
export function pageViewsToReopen(
  pages: readonly Pick<ScannedPage, 'url' | 'viewport'>[],
  findings: readonly Finding[],
): { urls: string[]; viewports: string[] } {
  const views = [
    ...pages.map((p) => ({ url: p.url, viewport: p.viewport })),
    ...findings.map((f) => ({ url: f.page.url, viewport: f.page.viewport })),
  ].filter((v) => !v.url.startsWith(REPO_PREFIX) && v.viewport !== DOCUMENT_VIEWPORT);
  return {
    urls: unique(views.map((v) => v.url)),
    viewports: unique(views.map((v) => v.viewport)),
  };
}

async function retestSite(options: RetestOptions, checkable: Finding[]): Promise<Outcome> {
  const startedAt = new Date().toISOString();
  const log = options.log ?? silentLogger;
  const config = resolveConfig(options.config);
  const site = checkable.filter((f) => !isRepoFinding(f));
  const givenTargets = options.targets?.length ? [...options.targets] : undefined;

  // Retest re-opens exactly the previous page views; `scan --previous` scans what was asked.
  const reopen = pageViewsToReopen(options.previous.pages, site);
  const viewportNames = reopen.viewports;
  const viewports = givenTargets
    ? config.viewports
    : viewportNames.flatMap((n) => viewportByName(n, config.viewports) ?? []);
  const unknownViewports = givenTargets
    ? []
    : viewportNames.filter((n) => !viewports.some((v) => v.name === n));
  if (!viewports.length) viewports.push(...config.viewports);

  // Relocation runs as a read-only engine inside the scan, so it sees every state the scan opens.
  const located = new Map<string, Location>();
  const reached = new Set<string>();
  const locator: Engine = {
    name: 'retest-locator',
    mutatesPage: false,
    async run(ctx: PageContext) {
      reached.add(pageKey(ctx.url, ctx.state, ctx.viewport.name));
      for (const f of site) {
        if (located.has(f.id) || f.page.viewport !== ctx.viewport.name) continue;
        if (f.page.url !== ctx.url || (f.page.state !== ctx.state && ctx.state !== 'default'))
          continue;
        const loc = await locateElement(ctx.page, f).catch(() => undefined);
        if (loc) located.set(f.id, loc);
      }
      return [];
    },
  };
  const engines = [...(options.engines ?? createEngines(config, options.only)), locator];
  const scanner = await createScanner({
    ...options,
    engines,
    config: {
      ...options.config,
      viewports,
      ...(givenTargets ? {} : { crawl: { ...options.config?.crawl, enabled: false } }),
      // Retest re-opens the earlier dark page views too (#504).
      ...(!givenTargets &&
      !config.colorSchemes.includes('dark') &&
      previousUsedDarkScheme(options.previous.pages, site)
        ? { colorSchemes: [...config.colorSchemes, 'dark' as const] }
        : {}),
    },
  });
  try {
    const urls = givenTargets
      ? await plannedUrls(scanner, [...givenTargets, ...scanner.config.targets])
      : reopen.urls;
    const collected = await collectScan(scanner, urls, { ...options, log });
    const findings = collected.findings;
    // The locator doesn't run in the dark colour-scheme pass (only the colour engines do); the
    // pass lists its state on the page views it scanned (#504).
    for (const p of collected.pages)
      for (const state of p.states.filter(isColorSchemeState))
        reached.add(pageKey(p.url, state, p.viewport));
    // The runner's own title checks (site pass, route step) ran when engine-at did.
    const ran = [
      ...scanner.engines.map((e) => e.name),
      ...(routeTitleCheckEnabled(scanner.engines) ? [RUNNER_ENGINE] : []),
    ];
    const verifiers = new Map(
      (options.verifiers ?? FIX_VERIFIERS).map((v) => [v.ruleId, v] as const),
    );

    const items: RetestItem[] = [];
    for (const f of site) {
      const view = collected.pages.find(
        (p) => p.url === f.page.url && p.viewport === f.page.viewport,
      );
      const pageError = unknownViewports.includes(f.page.viewport)
        ? `the viewport "${f.page.viewport}" is not known; add it to the config's viewports`
        : !view
          ? 'the page was not part of this scan'
          : view.error;
      const loc = located.get(f.id);
      const selectors = unique([f.target.selector, ...(loc ? [loc.selector] : [])]);
      const on = findingsOnElement(f, findings, selectors, options.previous.findings);
      const facts: RetestFacts = {
        ...retestEngineFacts(f, ran, collected),
        ...(pageError ? { pageError } : {}),
        stateReached:
          f.page.state === 'default' ||
          reached.has(pageKey(f.page.url, f.page.state, f.page.viewport)),
        locatedBy: loc?.method ?? 'none',
        sameRule: on.sameRule,
        otherRules: on.otherRules,
      };
      const verifier = verifiers.get(f.ruleId);
      const viewport = viewports.find((v) => v.name === f.page.viewport);
      if (
        verifier &&
        loc &&
        viewport &&
        !pageError &&
        facts.engineRan &&
        !on.sameRule.length &&
        !on.otherRules.length
      ) {
        const open = async () => {
          const opened = await scanner.session.newPage(viewport);
          try {
            const navigatedAt = new Date().toISOString();
            await gotoAndSettle(opened.page, f.page.url, config.timeoutMs);
            // Same rule as the scanner's own page loads (ADR 0012): a page that ends up outside
            // the allowed targets is not checked, and the fix check is inconclusive.
            if (options.egress)
              await assertLandedOnTarget(
                opened.page.url(),
                options.egress,
                scanner.session,
                navigatedAt,
              );
            return opened;
          } catch (err) {
            await opened.close().catch(() => undefined);
            throw err;
          }
        };
        facts.verification = await verifier
          .verify({ previous: f, selector: loc.selector, open })
          .catch((err: unknown): FixVerification => ({
            outcome: 'inconclusive',
            checks: [
              {
                id: 'error',
                label: 'Fix checks ran',
                passed: null,
                detail: err instanceof Error ? err.message : String(err),
              },
            ],
          }));
      }
      items.push(item(f, facts, loc ? { currentSelector: loc.selector } : {}));
    }
    const result = toScanResult(collected, {
      startedAt,
      targets: givenTargets ?? options.previous.targets.filter((t) => !t.startsWith(REPO_PREFIX)),
    });
    // Repo findings in a site retest (scan --previous with URLs) can't be re-checked here.
    const repoItems = checkable.filter(isRepoFinding).map((f) =>
      item(f, {
        engineRan: true,
        pageError: 'repo findings are retested with a repo scan, not a URL scan',
        stateReached: false,
        locatedBy: 'none',
        sameRule: [],
        otherRules: [],
      }),
    );
    return { result, items: [...items, ...repoItems] };
  } finally {
    await scanner.close();
  }
}

/** Repo path recorded in a repo report target (`repo:<absolute path>`). */
export const repoPathOf = (target: string): string => target.slice(REPO_PREFIX.length);

/**
 * Scans the app again (same app and screens, from `app.config.native`) and gives each previous
 * finding a status from what that scan captured (see `appRetestFacts`). The elements are looked up
 * in the new captures by selector; fix checks are web-only, so none run here.
 */
async function retestApp(
  options: RetestOptions,
  app: AppScanOptions,
  checkable: Finding[],
): Promise<Outcome> {
  const elements = createAppElementIndex();
  const result = await scanApp({
    ...app,
    onCapture: (capture, state) => {
      elements.add(capture, state);
      app.onCapture?.(capture, state);
    },
  });
  const ran = unique([
    ...nativeEngines(app.config).map((e) => e.name),
    ...result.findings.map((f) => f.engine),
  ]);
  const items = checkable.map((f) => {
    const { currentSelector, ...facts } = appRetestFacts(f, {
      current: result.findings,
      pages: result.pages,
      elements,
      engineRan: (engine) => engineRan(engine, ran),
      previousAll: options.previous.findings,
    });
    // An engine that failed on the screen did not look again: not verifiable, never fixed.
    const engine = retestEngineFacts(f, ran, result);
    return item(f, { ...facts, ...engine }, currentSelector ? { currentSelector } : {});
  });
  return { result, items };
}

/** Lines around a previous source finding where a new, different rule counts as `changed`. */
const CHANGED_LINE_WINDOW = 2;

/**
 * The retest item of one previous source finding (repo lint), from the current repo scan. Pure.
 * `match` is the current finding of the same rule `matchSourceFindings` paired it with. Without
 * one, a current finding that holds it folded in (a runtime 3.2.1/3.2.2 finding that took the
 * repo rule's handler line, `foldedInto`) keeps it `still-open`: the barrier is still reported.
 */
export function retestSourceFinding(
  f: Finding,
  scan: {
    current: readonly Finding[];
    previous: readonly Finding[];
    match?: Finding;
    fileExists: boolean;
  },
): RetestItem {
  const line = f.source?.line ?? 0;
  const other = scan.current.filter(
    (c) =>
      c.page.url === f.page.url &&
      c.page.state === 'source' &&
      c.ruleId !== f.ruleId &&
      Math.abs((c.source?.line ?? 0) - line) <= CHANGED_LINE_WINDOW &&
      !scan.previous.some((p) => p.ruleId === c.ruleId && p.page.url === c.page.url),
  );
  const into = scan.match ? undefined : foldedInto(f, scan.current);
  const same = scan.match ?? into;
  return item(
    f,
    {
      engineRan: true,
      stateReached: true,
      locatedBy: scan.fileExists ? 'source' : 'none',
      sameRule: same ? [same] : [],
      otherRules: other,
    },
    {
      ...(same ? { currentSelector: same.target.selector } : {}),
      ...(into
        ? {
            note: `${f.ruleId} is still reported: it is folded into ${into.ruleId}, which proves the same change of context on the running page and points at the handler line.`,
          }
        : {}),
    },
  );
}

async function retestRepo(
  options: RetestOptions,
  checkable: Finding[],
  repoTarget: string,
): Promise<Outcome> {
  const given = options.repoPath ?? repoPathOf(repoTarget);
  const root = isAbsolute(given) ? given : resolve(given);
  if (!existsSync(root))
    throw new Error(
      `The repo of the previous report is not at ${root}. Pass its current location (--repo <path>).`,
    );
  const config: ClearA11yConfig = resolveConfig(options.config);
  const scanned = await scanRepo({
    path: root,
    config: options.config,
    toolVersion: VERSION,
    ...(options.outDir ? { outDir: options.outDir } : {}),
    ...(options.only ? { only: options.only } : {}),
    ...(options.log ? { log: options.log } : {}),
    ...(options.session ? { session: options.session } : {}),
    ...(options.repo ?? {}),
  });
  const result = scanned.result;
  const current = result.findings;
  const ran = [
    ...(options.engines ?? createEngines(config, options.only)).map((e) => e.name),
    ...unique(current.map((f) => f.engine).filter((e) => e.startsWith('repo-'))),
    'repo-static',
  ];

  const source = checkable.filter((f) => f.page.state === 'source');
  const matched = matchSourceFindings(
    source,
    current.filter((f) => f.page.state === 'source'),
  );
  const items: RetestItem[] = [];
  for (const f of source) {
    const file = f.source?.file ?? f.page.url.slice(REPO_PREFIX.length);
    items.push(
      retestSourceFinding(f, {
        current,
        previous: options.previous.findings,
        match: matched.get(f.id),
        fileExists: existsSync(join(root, file)),
      }),
    );
  }
  // Runtime findings (Storybook stories, dev-server pages): matched by selector on the same page.
  for (const f of checkable.filter((x) => x.page.state !== 'source')) {
    const view = result.pages.find((p) => p.url === f.page.url && p.viewport === f.page.viewport);
    const on = findingsOnElement(f, current, [f.target.selector], options.previous.findings);
    items.push(
      item(f, {
        ...retestEngineFacts(f, ran, result),
        ...(view?.error
          ? { pageError: view.error }
          : !view
            ? { pageError: 'the page was not part of this scan' }
            : {}),
        stateReached: true,
        locatedBy: 'none',
        relocationUnavailable: true,
        sameRule: on.sameRule,
        otherRules: on.otherRules,
      }),
    );
  }
  return { result, items };
}
