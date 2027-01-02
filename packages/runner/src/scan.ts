import { createRequire } from 'node:module';
import {
  createPageContext,
  documentResponseOf,
  fileArtifactSink,
  gotoAndSettle,
  launchBrowser,
  maskedArtifactSink,
  nullArtifactSink,
  restoreWaitMs,
  silentLogger,
  type ArtifactSink,
  type EgressOptions,
  type BrowserSession,
  type OpenedPage,
  type Engine,
  type Observation,
  type PageContext,
  type Logger,
  type Page,
  type ScreenshotMasking,
} from '@clear-a11y/browser';
import {
  checkedRecords,
  DARK_SCHEME_STATE,
  IncompletePageReasonSchema,
  resolveConfig,
  resolveWithPasses,
  summarize,
  SCAN_RESULT_SCHEMA_VERSION,
  incompletePagesField,
  type ClearA11yConfig,
  type ClearA11yConfigInput,
  type ColorScheme,
  type Finding,
  type IncompletePage,
  type OptInFamily,
  type PassRecord,
  type ResolvedFinding,
  type ScanError,
  type ScannedPage,
  type ScanResult,
  type Viewport,
} from '@clear-a11y/core';
import {
  browserLinkSource,
  browserTextSource,
  crawl,
  flowAllowedOrigins,
  readPageLinks,
} from '@clear-a11y/crawler';
import { runFlows, setupFlows } from './flow-run.js';
import {
  carriedAfter,
  discoveryMayReset,
  FLOW_MAX_STATES,
  mayRestore,
  planFlowStep,
  sendsPageContent,
  slotAllowance,
  type StepRestore,
} from './flow-restore.js';
import { redactingLogger, redactScanResult } from './flows.js';
import {
  dropStateDuplicates,
  finalizeFindings,
  groupDefaultSizeTargets,
  mergeOverlappingRules,
  mergeStateParityOverlaps,
  settleOverlapsWithPasses,
} from './dedupe.js';
import { settleScrollRegions } from './scroll-regions.js';
import {
  colorSchemeEngines,
  darkPassConfig,
  darkPassEnabled,
  dropSchemeDuplicates,
  emulateColorScheme,
  keepDarkPass,
} from './color-scheme.js';
import { assertLandedOnTarget } from './egress.js';
import { createEngines } from './engines.js';
import { attachImageTextTo } from './ocr.js';
import { ENGINE_NAME as AT_ENGINE } from '@clear-a11y/engine-at';
import {
  ENGINE_NAME as STATES_ENGINE,
  surveyFlowControls,
  type SkippedControl,
} from '@clear-a11y/engine-states';
import { ENGINE_NAME as WIDGETS_ENGINE } from '@clear-a11y/engine-widgets';
import {
  createStateExplorer,
  noStates,
  type DiscoveredState,
  type StateDiscoverer,
} from './states.js';
import {
  createHoverLinkCheck,
  hoverLinkCheckEnabled,
  stepsWorthRunning,
  type CrossEngineStep,
} from './hover-links.js';
import {
  createStateParityCheck,
  stateParityCheckEnabled,
  type PageKeyboardParity,
} from './state-parity.js';
import { expandStatesIncomplete } from './states-incomplete.js';
import { incompleteFamiliesField, incompleteFamiliesOf } from './incomplete-families.js';
import { runEngine, takeDocuments } from './run-engine.js';
import { RUNNER_ENGINE, siteTitlePass, type PageTitleView } from './page-titles.js';
import {
  TEXT_SPACING_JOURNEY,
  TEXT_SPACING_JOURNEY_RULES,
  type JourneyGate,
  type JourneyOutcome,
} from './text-spacing-journey.js';
import { linkDestinationPass } from './link-destinations.js';
import { incomingLinkTitlePass, type PageLinksView } from './incoming-link-titles.js';
import { createRouteTitleCheck, readTitleView, routeTitleCheckEnabled } from './route-titles.js';
import {
  readControlNamesView,
  repeatedBlockCheckEnabled,
  repeatedBlockPass,
  type PageControlNames,
} from './repeated-blocks.js';
import {
  consistencyCheckEnabled,
  siteConsistencyPass,
  type PageConsistencyView,
} from './consistency.js';
import { readConsistencyView } from './consistency-page.js';
import { multipleWaysPass } from './multiple-ways.js';
import { formJourneyCheckEnabled, formJourneyPass, type PageFormView } from './form-journey.js';
import { readFormJourneyView } from './form-journey-page.js';
import { withTimeout } from './timeout.js';
import { createZoomWalkCheck, foldTabWalkLosses, zoomWalkCheckEnabled } from './tab-walk-zoom.js';
import { zoomWalkPageDeps } from './tab-walk-zoom-page.js';
import { reflowMenuCheckEnabled, reflowMenuPass } from './reflow-menu.js';
import { reflowMenuPageDeps } from './reflow-menu-page.js';
import { bypassNavigationCheckEnabled, createBypassNavigationCheck } from './bypass-navigation.js';
import { bypassNavigationPageDeps } from './bypass-navigation-page.js';
import {
  createNarrowReadingOrderCheck,
  dropNarrowDuplicates,
  narrowReadingOrderCheckEnabled,
} from './narrow-reading-order.js';
import { narrowReadingOrderPageDeps } from './narrow-reading-order-page.js';

export const VERSION: string = (
  createRequire(import.meta.url)('../package.json') as { version: string }
).version;

export interface ScannerOptions {
  config?: ClearA11yConfigInput;
  /** Explicit engines (tests). Defaults to the registry filtered by config. */
  engines?: Engine[];
  /** Limit to these engine keys, e.g. ["static"] for the axe-only baseline. */
  only?: readonly string[];
  /** Report directory: screenshot crops are written to `<outDir>/artifacts`. */
  outDir?: string;
  artifacts?: ArtifactSink;
  log?: Logger;
  /** Reuse an existing browser session (it is not closed by the scanner). */
  session?: BrowserSession;
  /**
   * For servers scanning on behalf of others. The browser the scanner launches sends every
   * request through the egress guard (private addresses refused unless allowlisted; see
   * `startEgressGuard`), and each page must end, after redirects, on an allowed target (the
   * allowlist when set, otherwise a public address) or it is reported as a page error and not
   * analyzed. Pass the same policy to a `session` you launch yourself.
   */
  egress?: EgressOptions;
  /**
   * Finds the hidden states (menus, dialogs, form errors) every engine also scans. Defaults to
   * engine-states' explorer when the `states` engine is enabled, otherwise no states.
   */
  discoverStates?: StateDiscoverer;
  /** Set to false to scan only the default state of each page. */
  states?: boolean;
  /**
   * Runs after every navigation, before states are replayed and engines run: waits for content that
   * renders late (a Storybook story inside #storybook-root). Errors are ignored.
   */
  prepare?: (page: Page) => Promise<void>;
  /**
   * Set to false to keep one `visual/target-size` default-size question per target instead of one
   * per page view (`groupDefaultSizeTargets`). For callers that merge the findings with other
   * engines' findings afterwards (`scanLivePage`) and group them themselves.
   */
  groupDefaultSizeTargets?: boolean;
}

export interface PageScanResult {
  findings: Finding[];
  pages: ScannedPage[];
  errors: ScanError[];
  /** Verified passes recorded by deterministic engines (ADR 0003). */
  passes?: PassRecord[];
  /**
   * Findings dropped because a deterministic pass settled them: `needs-review` questions (ADR 0003)
   * and findings of an overlapping rule a settling rule measured, at any tier (ADR 0034), such as
   * axe-core `target-size` findings engine-visual measured and passed. Never reported as findings;
   * the benchmark's target-size disagreement list reads them (#562, `settledTargetSizes`).
   */
  resolved?: ResolvedFinding[];
  /**
   * Page views an engine (or state discovery, as `engine-states`) reported as not finished: its
   * time budget, a cap or another gap (`ScanResult.incompletePages`, ADR 0026). Omitted when there are none. Not
   * deduped: the same page view can appear twice (state discovery and the states engine both
   * report as `engine-states`), so anything that assembles a ScanResult from this must dedupe with
   * core's `incompletePagesField` / `orderIncompletePages`.
   */
  incompletePages?: IncompletePage[];
  /**
   * The page's title, main heading and a content hash, read once in the default state of the first
   * viewport when engine-at runs. `collectScan` compares them across pages (`siteTitlePass`) and
   * looks link destinations up among them (`linkDestinationPass`).
   */
  titleViews?: PageTitleView[];
  /**
   * The page's links with their text, read once with `titleViews`. `collectScan` gives each page
   * the text of links on other scanned pages that point at it, as evidence for its title
   * (`incomingLinkTitlePass`, #203).
   */
  pageLinks?: PageLinksView[];
  /**
   * The names of the page's links and controls, read once in the default state of the first
   * viewport when engine-keyboard runs. `collectScan` compares repeated blocks across pages
   * (`repeatedBlockPass`). `scanLivePage` passes on the names its interactive scan read, for the
   * Playwright reporter's merge across tests.
   */
  controlNames?: PageControlNames[];
  /**
   * The page's links, buttons and navigations, read once in the default state of the first
   * viewport when engine-at runs. `collectScan` compares them across pages
   * (`siteConsistencyPass`: 3.2.3, 3.2.4, 3.2.6, #119) and judge whether a site offers more than
   * one way to find its pages (`multipleWaysPass`: 2.4.5).
   */
  consistencyViews?: PageConsistencyView[];
  /**
   * The page's forms and controls, read once in the default state of the first viewport (and on
   * the live page of each flow `scan` step) when engine-states runs. `collectScan` follows forms
   * from page to page (`formJourneyPass`: 3.3.7, 3.3.4, #119); `runFlows` follows a flow's steps.
   */
  formViews?: PageFormView[];
  /**
   * Keyboard parity per page view (#193): "N of M mouse-reachable states reached by keyboard",
   * with the states reached through others counted apart (`PageKeyboardParity`). Present when the
   * parity step ran (the states and keyboard engines are on and the page view had a state the
   * pointer opened). Default state only. Runner data for the benchmark and reports; not part of
   * core's `ScanResult`.
   */
  keyboardParity?: PageKeyboardParity[];
}

/** What `scanFlowStep` adds to a page scan: what didn't run and what exploring leaves alone. */
export interface FlowStepScanResult extends PageScanResult {
  /**
   * Engines that didn't run at the step, or whose findings there were dropped (listed in
   * `incompletePages`): those that send page content to a model, state discovery, engines that
   * change the page without `runsOnFlowSteps`, and those left without a replay of the step.
   */
  enginesNotRun: string[];
  /** Controls the state explorer never activates on this page (commit-like or destructive names). */
  skippedControls: SkippedControl[];
}

export interface Scanner {
  config: ClearA11yConfig;
  session: BrowserSession;
  engines: Engine[];
  scanUrl(url: string): Promise<PageScanResult>;
  /**
   * Scans a page a recorded flow reached as the page state `state` (`<flow id>/<label>`, ADR 0035).
   * Engines that only read the page run on the live page, so the flow can go on from it. Engines
   * that change the page and declare `runsOnFlowSteps` each run on a fresh replay of the step from
   * `restorer` (ADR 0035, section 4), with `ctx.restore` for any further clean copy, within the
   * step's replay limit (`planFlowStep`). The rest (engines that send page content to a model, other
   * engines that change the page, those left without a replay, state discovery and the steps that
   * join engines) are recorded in `incompletePages` (`incomplete`) and listed in `enginesNotRun`,
   * so the report shows the gap instead of counting it as checked. Without `restorer` no engine
   * that changes the page runs (`"restore": "none"`). `artifacts` overrides the screenshot sink.
   * `masking` (a flow that typed a value, ADR 0036 section 4) masks every evidence screenshot on
   * the step and its replays, and the sink then stores only images taken with the mask.
   */
  scanFlowStep(
    page: Page,
    input: {
      state: string;
      viewport: Viewport;
      artifacts?: ArtifactSink;
      masking?: ScreenshotMasking;
      restorer?: StepRestore;
      /**
       * The text spacing journey check, at the flow's last `scan` step that gets replays (ADR
       * 0035, Amendment 6): it gets replays last, after the joined checks, within the step's limit.
       */
      journey?: FlowStepJourney;
    },
  ): Promise<FlowStepScanResult>;
  close(): Promise<void>;
}

export { sendsPageContent };

/** The text spacing journey check as `scanFlowStep` runs it (`runTextSpacingJourney`). */
export interface FlowStepJourney {
  run(gate: JourneyGate): Promise<JourneyOutcome>;
}

const DEFAULT_STATE: DiscoveredState = { id: 'default', meta: { kind: 'default' } };

/** Observations kept per page, state and viewport (ADR 0018); later ones are dropped. */
export const MAX_OBSERVATIONS = 200;

export async function createScanner(options: ScannerOptions = {}): Promise<Scanner> {
  const config = resolveConfig(options.config);
  const log = options.log ?? silentLogger;
  const engines = options.engines ?? createEngines(config, options.only);
  const artifacts =
    options.artifacts ??
    (options.outDir && config.output.screenshots
      ? fileArtifactSink(options.outDir)
      : nullArtifactSink);
  const statesEnabled =
    options.states !== false &&
    (options.only?.length ? options.only.includes('states') : config.engines.states !== false);
  // Language switchers in menus and selects become a state only when engine-at runs to judge it.
  const discover = !statesEnabled
    ? noStates
    : (options.discoverStates ??
      createStateExplorer({ languageSwitches: engines.some((e) => e.name === AT_ENGINE) }));
  const ownSession = !options.session;
  const session =
    options.session ??
    (await launchBrowser({
      storageState: config.auth.storageState,
      ...(options.egress ? { egress: options.egress } : {}),
    }));
  const readOnly = engines.filter((e) => e.mutatesPage === false);
  const mutating = engines.filter((e) => e.mutatesPage !== false);
  // The dark colour-scheme pass (#504): off unless `colorSchemes` lists "dark". Only the engines
  // whose checks depend on colours run there, with the checks the scheme can't change switched off.
  const darkEngines = darkPassEnabled(config) ? colorSchemeEngines(engines) : [];
  const darkConfig = darkEngines.length ? darkPassConfig(config) : config;
  // Steps that join two engines (engines never import each other), run like mutating engines in
  // the default state: hover-revealed links checked from the keyboard (states + keyboard, #131).
  // Each is asked first, on the loaded page, whether the page needs it, so most pages skip the
  // extra page load.
  // Runner steps of the same kind: stale titles after a client-side route change (#203).
  const titleChecks = routeTitleCheckEnabled(engines);
  // Blocks of links compared across pages after the scan (repeatedBlockPass, #206).
  const blockChecks = repeatedBlockCheckEnabled(engines);
  // Navigation, names and help compared across pages after the scan (siteConsistencyPass, #119).
  const consistencyChecks = consistencyCheckEnabled(engines);
  // Forms followed from page to page after the scan, and along flows (formJourneyPass, #119).
  const formChecks = formJourneyCheckEnabled(engines);
  // Menus opened at 320 px with engine-states to settle or raise visual's lost-content questions (#197).
  const reflowMenus = reflowMenuCheckEnabled(engines, statesEnabled);
  // States the explorer opened with the pointer, opened again with keys only (states + keyboard,
  // #193): run once per page view after the states, on a fresh load, when some state needs it.
  const parityChecks = stateParityCheckEnabled(engines, statesEnabled);
  const crossEngine: CrossEngineStep[] = [
    ...(hoverLinkCheckEnabled(engines, statesEnabled) ? [createHoverLinkCheck()] : []),
    ...(titleChecks ? [createRouteTitleCheck()] : []),
    // The Tab walk again at 320 CSS px and at 200% text, compared with the walk at the scan
    // viewport: controls the keyboard loses there (keyboard + visual, #197 lead 2, #198).
    ...(zoomWalkCheckEnabled(engines) ? [createZoomWalkCheck(zoomWalkPageDeps)] : []),
    // "Next heading" and "next main landmark" with engine-at's virtual screen reader, judged
    // against the leading block engine-keyboard reads: a pass when they reach the content, a
    // question when the only headings after the block's start are in the menu (2.4.1, #206).
    ...(bypassNavigationCheckEnabled(engines)
      ? [createBypassNavigationCheck(bypassNavigationPageDeps)]
      : []),
    // engine-at's reading-order check again at 320 CSS px, where sites often move content with
    // max-width media queries (1.3.2, #199 lead 2); deduplicated against the scan viewports below.
    ...(narrowReadingOrderCheckEnabled(engines)
      ? [createNarrowReadingOrderCheck(narrowReadingOrderPageDeps)]
      : []),
  ];

  async function open(
    url: string,
    viewport: Viewport,
    state?: DiscoveredState,
    scheme?: ColorScheme,
  ) {
    const opened = await session.newPage(viewport);
    try {
      // A scheme is emulated before the page loads, so its first paint already uses it.
      const schemeApplied = scheme ? await emulateColorScheme(opened.page, scheme) : undefined;
      const navigatedAt = new Date().toISOString();
      await gotoAndSettle(opened.page, url, config.timeoutMs);
      await schemeApplied?.();
      if (options.egress)
        await assertLandedOnTarget(opened.page.url(), options.egress, session, navigatedAt);
      if (options.prepare) await options.prepare(opened.page).catch(() => undefined);
      if (state?.meta.replay) await state.meta.replay(opened.page);
      if (state?.verify && !(await state.verify(opened.page))) {
        throw new Error('state did not verify after replay');
      }
    } catch (err) {
      await opened.close();
      throw err;
    }
    return opened;
  }

  async function scanViewport(url: string, viewport: Viewport, out: PageScanResult) {
    const page: ScannedPage = { url, viewport: viewport.name, states: [] };
    out.pages.push(page);
    const base = await open(url, viewport).catch((err: unknown) => {
      page.error = err instanceof Error ? err.message : String(err);
      return undefined;
    });
    if (!base) return;
    // Observations (ADR 0018) are shared by the engines of one page, state and viewport.
    let observations: Observation[] = [];
    const ctxFor =
      (p: typeof base.page, state: DiscoveredState) =>
      (
        recordPass?: PageContext['recordPass'],
        reportIncomplete?: PageContext['reportIncomplete'],
      ) =>
        createPageContext({
          page: p,
          url,
          viewport,
          config,
          state: state.id,
          stateMeta: state.meta,
          artifacts,
          log,
          ...(recordPass ? { recordPass } : {}),
          ...(reportIncomplete ? { reportIncomplete } : {}),
          recordObservation: (o) => {
            if (observations.length < MAX_OBSERVATIONS) observations.push(o);
          },
          observations: () => observations,
        });

    let states: DiscoveredState[] = [DEFAULT_STATE];
    page.title = await base.page.title().catch(() => '');
    // Titles are compared across pages after the scan (siteTitlePass): read once per page.
    if (titleChecks && viewport === config.viewports[0]) {
      const view = await readTitleView(base.page, viewport.name).catch(() => undefined);
      if (view) (out.titleViews ??= []).push({ ...view, url });
      const links = await readPageLinks(base.page).catch(() => undefined);
      if (links) (out.pageLinks ??= []).push({ url, links });
    }
    if (blockChecks && viewport === config.viewports[0]) {
      const names = await readControlNamesView(base.page).catch(() => undefined);
      if (names) (out.controlNames ??= []).push({ ...names, url });
    }
    if (consistencyChecks && viewport === config.viewports[0]) {
      const view = await readConsistencyView(base.page, url, viewport.name).catch(() => undefined);
      if (view) (out.consistencyViews ??= []).push(view);
    }
    if (formChecks && viewport === config.viewports[0]) {
      const view = await readFormJourneyView(base.page, url, viewport.name, DEFAULT_STATE.id).catch(
        () => undefined,
      );
      if (view) (out.formViews ??= []).push(view);
    }
    if (discover !== noStates) {
      // Discovery clicks, hovers and submits: give it its own page so the default state stays
      // pristine (no leftover hover, focus, route guard or submitted values).
      let explorer: OpenedPage | undefined;
      // Discovery cut short by its deadline (not `maxStates`) left states unexplored: record it
      // for the page's base state as engine-states (ADR 0026). Reports after it settled are ignored.
      let discovering = true;
      const discoveryCut: NonNullable<PageContext['reportIncomplete']> = (reason) => {
        // A custom discoverer could pass anything; only known reasons are recorded.
        if (!discovering || !IncompletePageReasonSchema.safeParse(reason).success) return;
        discovering = false;
        (out.incompletePages ??= []).push({
          url,
          state: DEFAULT_STATE.id,
          viewport: viewport.name,
          engine: STATES_ENGINE,
          reason,
        });
      };
      try {
        explorer = await open(url, viewport);
        states = [
          DEFAULT_STATE,
          ...(await withTimeout(
            discover(ctxFor(explorer.page, DEFAULT_STATE)(undefined, discoveryCut)),
            config.timeoutMs,
            'state discovery',
          )),
        ];
      } catch (err) {
        out.errors.push({
          url,
          state: 'default',
          viewport: viewport.name,
          engine: 'state-discovery',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        discovering = false;
        await explorer?.close().catch(() => undefined);
      }
    }

    for (const state of states) {
      const isDefault = state === DEFAULT_STATE;
      let replayError = '';
      const shared: OpenedPage | undefined = isDefault
        ? base
        : await open(url, viewport, state).catch((err: unknown) => {
            replayError = err instanceof Error ? err.message : String(err);
            return undefined;
          });
      if (!shared) {
        log.warn('skipping state', { url, state: state.id, message: replayError });
        out.errors.push({
          url,
          state: state.id,
          viewport: viewport.name,
          engine: 'runner',
          message: `could not replay state: ${replayError}`,
        });
        continue;
      }
      page.states.push(state.id);
      observations = [];
      // States are explored from the default page only; the explorer itself skips replayed states.
      const applies = (e: Engine) => isDefault || e.name !== STATES_ENGINE;
      for (const engine of readOnly.filter(applies).filter((e) => !e.readsObservations)) {
        await runEngine(engine, ctxFor(shared.page, state), out, { config, log });
      }
      const steps =
        isDefault && crossEngine.length
          ? await stepsWorthRunning(crossEngine, ctxFor(shared.page, state)())
          : [];
      for (const engine of [...mutating.filter(applies), ...steps]) {
        const fresh = await open(url, viewport, isDefault ? undefined : state).catch(
          () => undefined,
        );
        if (!fresh) continue;
        await runEngine(engine, ctxFor(fresh.page, state), out, { config, log });
        await fresh.close();
      }
      // Engines that read observations run last, on the untouched shared page (ADR 0018).
      for (const engine of readOnly.filter(applies).filter((e) => e.readsObservations)) {
        await runEngine(engine, ctxFor(shared.page, state), out, { config, log });
      }
      // The words engine-ocr read in images go with at/image-of-text findings (ADR 0037).
      attachImageTextTo(
        out.findings,
        { url, state: state.id, viewport: viewport.name },
        observations,
      );
      if (shared !== base) await shared.close();
    }
    // Keyboard parity (#193): the pointer-opened states, tried again with keys from a fresh load.
    const parity = parityChecks
      ? createStateParityCheck(states, undefined, (p) => (out.keyboardParity ??= []).push(p))
      : undefined;
    if (parity) {
      const fresh = await open(url, viewport).catch(() => undefined);
      if (fresh) {
        observations = [];
        await runEngine(parity, ctxFor(fresh.page, DEFAULT_STATE), out, { config, log });
        await fresh.close();
      }
    }
    // engine-states' findings carry the states it opened; its budget cut on default covers them.
    if (out.incompletePages)
      out.incompletePages = expandStatesIncomplete(out.incompletePages, page);
    await base.close();
    if (darkEngines.length) await scanDarkScheme(url, viewport, page, out);
  }

  /**
   * The dark colour-scheme pass of one page view (#504): the page loaded again with
   * `prefers-color-scheme: dark` emulated, in its default state only, as the state
   * `color-scheme:dark`. Read-only engines share one load and the others get a fresh load each,
   * as in the light pass. Only findings, passes and gaps of colour criteria are kept
   * (`keepDarkPass`); the time the pass took is logged.
   */
  async function scanDarkScheme(
    url: string,
    viewport: Viewport,
    page: ScannedPage,
    out: PageScanResult,
  ): Promise<void> {
    const started = Date.now();
    const state: DiscoveredState = { id: DARK_SCHEME_STATE, meta: DEFAULT_STATE.meta };
    const dark: PageScanResult = { findings: [], pages: [], errors: [], passes: [] };
    let observations: Observation[] = [];
    let ran = false;
    const ctxFor =
      (p: Page) =>
      (
        recordPass?: PageContext['recordPass'],
        reportIncomplete?: PageContext['reportIncomplete'],
      ) =>
        createPageContext({
          page: p,
          url,
          viewport,
          config: darkConfig,
          state: state.id,
          stateMeta: state.meta,
          artifacts,
          log,
          ...(recordPass ? { recordPass } : {}),
          ...(reportIncomplete ? { reportIncomplete } : {}),
          recordObservation: (o) => {
            if (observations.length < MAX_OBSERVATIONS) observations.push(o);
          },
          observations: () => observations,
        });
    const load = () =>
      open(url, viewport, undefined, 'dark').catch((err: unknown) => {
        dark.errors.push({
          url,
          state: state.id,
          viewport: viewport.name,
          engine: 'runner',
          message: `could not load the page in the dark colour scheme: ${
            err instanceof Error ? err.message : String(err)
          }`,
        });
        return undefined;
      });
    const shared = darkEngines.some((e) => e.mutatesPage === false) ? await load() : undefined;
    if (shared) {
      for (const engine of darkEngines.filter((e) => e.mutatesPage === false)) {
        await runEngine(engine, ctxFor(shared.page), dark, { config: darkConfig, log });
        ran = true;
      }
      await shared.close();
    }
    for (const engine of darkEngines.filter((e) => e.mutatesPage !== false)) {
      observations = [];
      const fresh = await load();
      if (!fresh) continue;
      await runEngine(engine, ctxFor(fresh.page), dark, { config: darkConfig, log });
      ran = true;
      await fresh.close();
    }
    if (ran) page.states.push(state.id);
    const kept = keepDarkPass(dark);
    out.findings.push(...kept.findings);
    out.errors.push(...kept.errors);
    out.passes?.push(...(kept.passes ?? []));
    if (kept.incompletePages?.length) (out.incompletePages ??= []).push(...kept.incompletePages);
    log.info('dark colour-scheme pass', {
      url,
      viewport: viewport.name,
      engines: darkEngines.map((e) => e.name),
      findings: kept.findings.length,
      ms: Date.now() - started,
    });
  }

  async function scanFlowStep(
    page: Page,
    input: {
      state: string;
      viewport: Viewport;
      artifacts?: ArtifactSink;
      masking?: ScreenshotMasking;
      restorer?: StepRestore;
      journey?: FlowStepJourney;
    },
  ): Promise<FlowStepScanResult> {
    const { state, viewport, restorer, masking } = input;
    // With masking, the step's sink stores only images taken with the mask (ADR 0036, section 4).
    const stepArtifacts = masking
      ? maskedArtifactSink(input.artifacts ?? artifacts, masking, log)
      : (input.artifacts ?? artifacts);
    const url = page.url();
    const out: PageScanResult = { findings: [], pages: [], errors: [], passes: [] };
    const scanned: ScannedPage = {
      url,
      viewport: viewport.name,
      states: [state],
      title: await page.title().catch(() => ''),
    };
    out.pages.push(scanned);
    /** A page context on `p`: the step itself, or (with `opened`) a state opened on a replay of it. */
    const ctxFor =
      (
        p: Page,
        options: {
          observations: Observation[];
          restore?: PageContext['restore'];
          opened?: DiscoveredState;
        },
      ) =>
      (
        recordPass?: PageContext['recordPass'],
        reportIncomplete?: PageContext['reportIncomplete'],
      ) =>
        createPageContext({
          page: p,
          url,
          viewport,
          config,
          // States opened at a flow step are written under it (ADR 0035, section 4).
          state: options.opened ? `${state}>${options.opened.id}` : state,
          stateMeta: options.opened ? options.opened.meta : { kind: 'flow' },
          artifacts: stepArtifacts,
          ...(masking ? { screenshotMasking: masking } : {}),
          log,
          flowStep: true,
          ...(options.restore ? { restore: options.restore } : {}),
          ...(recordPass ? { recordPass } : {}),
          ...(reportIncomplete ? { reportIncomplete } : {}),
          recordObservation: (o) => {
            if (options.observations.length < MAX_OBSERVATIONS) options.observations.push(o);
          },
          observations: () => options.observations,
        });
    const liveObservations: Observation[] = [];
    const live = (p: Page) => ctxFor(p, { observations: liveObservations });
    // The joined checks that run on replays (hover links, the Tab walk at zoom, bypass
    // navigation), asked on the live page, read-only, whether the page needs them.
    const joinSteps = crossEngine.filter((s) => s.runsOnFlowSteps === true);
    const worth = joinSteps.length ? await stepsWorthRunning(joinSteps, live(page)()) : [];
    // State discovery runs on a replay when the discoverer resets only through `ctx.restore`.
    const discoveryOnFlow = discover !== noStates && discover.runsOnFlowSteps === true;
    // Engines that send page content to a model (AI judges, personas) never see a flow page until
    // their requests are redacted before they are sent (ADR 0036, section 4).
    const plan = planFlowStep(engines, restorer?.left ?? 0, {
      discovery: discoveryOnFlow,
      steps: worth,
      journey: input.journey !== undefined,
    });
    const notRun: string[] = plan.notRun.map((e) => e.name);
    /** Records an engine or joined check that didn't run here (or whose findings were dropped). */
    const notRunHere = (label: string, engine: string, ruleIds?: readonly string[]) => {
      notRun.push(label);
      for (const ruleId of ruleIds?.length ? ruleIds : [undefined]) {
        (out.incompletePages ??= []).push({
          url,
          state,
          viewport: viewport.name,
          engine,
          reason: 'incomplete',
          ...(ruleId ? { ruleId } : {}),
        });
      }
    };
    if (discover !== noStates && !discoveryOnFlow) notRun.push(STATES_ENGINE);
    if (plan.discoveryNotRun) notRun.push(STATES_ENGINE);
    for (const step of plan.stepsNotRun) {
      notRunHere(step.flowName ?? step.name, step.name, step.ruleIds);
    }
    if (plan.journeyNotRun) {
      notRunHere(TEXT_SPACING_JOURNEY, RUNNER_ENGINE, TEXT_SPACING_JOURNEY_RULES);
    }
    // The step's forms, read on the live page before any engine: `runFlows` follows them along the
    // flow (3.3.7, 3.3.4). Only reads; whether a field holds a value is read, never the value.
    if (formChecks) {
      const view = await readFormJourneyView(page, url, viewport.name, state).catch(
        () => undefined,
      );
      if (view) out.formViews = [view];
    }
    for (const engine of plan.live.filter((e) => !e.readsObservations)) {
      await runEngine(engine, live(page), out, { config, log });
    }
    // Engines that change the page each get a fresh replay of the step, never the live page the
    // flow goes on from, and never a reload of its address (ADR 0035, section 4). The replays'
    // own clock starts now, after the live engines, so their time isn't taken from the replays.
    restorer?.start();
    // Each slot may use its first page, its share, and what the slots before it left (Amendment 2).
    let carried = 0;
    // Engines in opened states: those that got a replay here, except engine-states (it explores
    // from the step itself) and engine-widgets (its scripts run in a page's own state only).
    const stateEngines = plan.slots.flatMap((slot) =>
      slot.kind === 'engine' &&
      slot.engine.name !== STATES_ENGINE &&
      slot.engine.name !== WIDGETS_ENGINE
        ? [slot.engine]
        : [],
    );
    for (const slot of plan.slots) {
      if (!restorer) break;
      const allowance = slotAllowance(slot.share, carried);
      const before = restorer.used;
      const usedHere = () => restorer.used - before;
      let refused = false;
      /** A replay for this slot's own reset, within its allowance. */
      const replay = async (): Promise<Page | undefined> => {
        if (!mayRestore(usedHere(), allowance, restorer.left)) {
          refused = true;
          return undefined;
        }
        return restorer.restore();
      };
      if (slot.kind === 'journey') {
        await runJourney(allowance, usedHere);
      } else if (slot.kind === 'discovery') {
        await exploreOnReplay(replay, () => allowance - usedHere());
      } else {
        const engine = slot.kind === 'engine' ? slot.engine : slot.step;
        const label = slot.kind === 'step' ? (slot.step.flowName ?? slot.step.name) : engine.name;
        const ruleIds = slot.kind === 'step' ? slot.step.ruleIds : undefined;
        const own = await runOnReplay(engine, replay, undefined, ruleIds);
        if (own === 'no-page') notRunHere(label, engine.name, ruleIds);
        else if (own === 'dropped') notRunHere(label, engine.name, ruleIds);
        else if (refused && !own.reportedIncomplete) {
          // It asked for a replay past its share and didn't say what it left: a cap (ADR 0026).
          for (const ruleId of ruleIds?.length ? ruleIds : [undefined]) {
            (out.incompletePages ??= []).push({
              url,
              state,
              viewport: viewport.name,
              engine: engine.name,
              reason: 'cap',
              ...(ruleId ? { ruleId } : {}),
            });
          }
        }
      }
      carried = carriedAfter(allowance, usedHere());
    }
    for (const engine of plan.live.filter((e) => e.readsObservations)) {
      await runEngine(engine, live(page), out, { config, log });
    }
    attachImageTextTo(out.findings, { url, state, viewport: viewport.name }, liveObservations);

    /**
     * Runs one engine or joined check on a fresh replay of the step, with `ctx.restore` for its own
     * resets (`replay`, which keeps it within its allowance). Its findings are dropped when a page
     * it used left the allowed origins or the step's address. Every page it used is released.
     */
    async function runOnReplay(
      engine: Engine,
      replay: () => Promise<Page | undefined>,
      opened?: { state: DiscoveredState; observations: Observation[] },
      ruleIds?: readonly string[],
    ): Promise<'no-page' | 'dropped' | { reportedIncomplete: boolean }> {
      if (!restorer) return 'no-page';
      const fresh = await replay();
      if (!fresh) return 'no-page';
      const used: Page[] = [fresh];
      const own: PageScanResult = { findings: [], pages: [], errors: [], passes: [] };
      // Set once the engine is done: a replay it asked for that arrives later (it timed out while
      // the replay ran) is closed at once instead of staying open until the step ends.
      let finished = false;
      const blockedBefore = restorer.blocked;
      try {
        if (opened && !(await openState(fresh, opened.state))) return 'no-page';
        await runEngine(
          engine,
          (recordPass, reportIncomplete) => {
            const ctx: PageContext = ctxFor(fresh, {
              observations: opened?.observations ?? [],
              ...(opened ? { opened: opened.state } : {}),
              restore: async () => {
                const next = await replay();
                if (!next) return undefined;
                if (finished) {
                  await restorer.release(next);
                  return undefined;
                }
                used.push(next);
                ctx.page = next;
                const response = documentResponseOf(next);
                if (response) ctx.documentResponse = response;
                else delete ctx.documentResponse;
                return next;
              },
            })(recordPass, reportIncomplete);
            return ctx;
          },
          own,
          { config, log },
        );
        // A replayed page that left the allowed origins while the engine worked: nothing it read
        // there is kept.
        const left = used.map((p) => restorer.pageProblem(p)).find((p) => p !== undefined);
        if (left) {
          const where = opened ? `${state}>${opened.state.id}` : state;
          log.warn(`${engine.name}: findings at flow step ${where} dropped`, { message: left });
          out.errors.push({
            url,
            state: where,
            viewport: viewport.name,
            engine: engine.name,
            message: `findings dropped: while it worked on a replay of the step, ${left}`,
          });
          return 'dropped';
        }
        out.findings.push(...own.findings);
        out.errors.push(...own.errors);
        out.passes?.push(...(own.passes ?? []));
        if (own.incompletePages?.length) (out.incompletePages ??= []).push(...own.incompletePages);
        // The replay guard stopped a request, a navigation, a new page or a WebSocket message set off by
        // what the engine did: the engine didn't see what would have followed, so it didn't
        // finish there (ADR 0035, Amendment 2).
        const guarded = restorer.blocked > blockedBefore;
        if (guarded) {
          const where = opened ? `${state}>${opened.state.id}` : state;
          log.debug(`${engine.name}: the replay guard stopped a request at flow step ${where}`);
          for (const ruleId of ruleIds?.length ? ruleIds : [undefined]) {
            (out.incompletePages ??= []).push({
              url,
              state: where,
              viewport: viewport.name,
              engine: engine.name,
              reason: 'incomplete',
              ...(ruleId ? { ruleId } : {}),
            });
          }
        }
        return { reportedIncomplete: guarded || (own.incompletePages?.length ?? 0) > 0 };
      } finally {
        finished = true;
        // Each replay's browser context is closed once the engine is done with it.
        for (const p of used) await restorer.release(p);
      }
    }

    /**
     * The text spacing journey check (ADR 0035, Amendment 6), last in replay order: its journey
     * replays (with the spacing on, then the control without it) come from the step's restorer,
     * within the check's allowance. It gets no replay: listed not run. A replay that gave no
     * result, or no replay left for the control: `incomplete` or `cap` for its rule. Nothing it
     * does reaches the live page.
     */
    async function runJourney(allowance: number, usedHere: () => number): Promise<void> {
      if (!restorer || !input.journey) return;
      const journey = restorer.journey?.bind(restorer);
      const outcome: JourneyOutcome = await input.journey
        .run({
          replay: async (j) => {
            if (!journey || !mayRestore(usedHere(), allowance, restorer.left)) return 'refused';
            return journey(j);
          },
          release: (p) => restorer.release(p),
          read: (work) =>
            restorer.journeyRead ? restorer.journeyRead(work) : Promise.resolve(undefined),
        })
        .catch((): JourneyOutcome => ({ kind: 'incomplete', reason: 'incomplete' }));
      if (outcome.kind === 'not-run') {
        notRunHere(TEXT_SPACING_JOURNEY, RUNNER_ENGINE, TEXT_SPACING_JOURNEY_RULES);
      } else if (outcome.kind === 'incomplete') {
        for (const ruleId of TEXT_SPACING_JOURNEY_RULES) {
          (out.incompletePages ??= []).push({
            url,
            state,
            viewport: viewport.name,
            engine: RUNNER_ENGINE,
            reason: outcome.reason,
            ruleId,
          });
        }
      } else if (outcome.kind === 'finding') {
        out.findings.push(outcome.finding);
      }
    }

    /** Re-opens a discovered state on a replay of the step (`replay`, then `verify`). */
    async function openState(p: Page, opened: DiscoveredState): Promise<boolean> {
      try {
        if (opened.meta.replay) await opened.meta.replay(p);
        if (opened.verify && !(await opened.verify(p)))
          throw new Error('state did not verify after replay');
        return true;
      } catch (err) {
        out.errors.push({
          url,
          state: `${state}>${opened.id}`,
          viewport: viewport.name,
          engine: 'runner',
          message: `could not replay state: ${err instanceof Error ? err.message : String(err)}`,
        });
        return false;
      }
    }

    /**
     * State discovery on a replay of the step (ADR 0035, Amendment 2): it explores there, undoing
     * each candidate without a reset when it can, and takes another replay only while what stays
     * in its allowance still scans the states it kept (`discoveryMayReset`). Each state kept (at
     * most `FLOW_MAX_STATES`) is then scanned on its own replays, with the state re-opened on top
     * of the journey: read-only engines on one, and each engine in `stateEngines` on its own.
     * States the allowance can't cover are reported `cap` for engine-states.
     */
    async function exploreOnReplay(
      replay: () => Promise<Page | undefined>,
      allowanceLeft: () => number,
    ): Promise<void> {
      if (!restorer) return;
      const first = await replay();
      if (!first) {
        notRun.push(STATES_ENGINE);
        return;
      }
      const used: Page[] = [first];
      const perState = 1 + stateEngines.length;
      const blockedBefore = restorer.blocked;
      // Set once discovery is done: a replay that arrives later is closed at once.
      let finished = false;
      // Discovery cut short (its deadline, or no replay left to reset with) left states
      // unexplored: recorded once for the step as engine-states (ADR 0026).
      let discovering = true;
      const cutDiscovery: NonNullable<PageContext['reportIncomplete']> = (reason) => {
        if (!discovering || !IncompletePageReasonSchema.safeParse(reason).success) return;
        discovering = false;
        (out.incompletePages ??= []).push({
          url,
          state,
          viewport: viewport.name,
          engine: STATES_ENGINE,
          reason,
        });
      };
      let found: DiscoveredState[] = [];
      try {
        const ctx: PageContext = ctxFor(first, {
          observations: [],
          restore: async () => {
            const next = await replay();
            if (!next) return undefined;
            if (finished) {
              await restorer.release(next);
              return undefined;
            }
            used.push(next);
            ctx.page = next;
            return next;
          },
        })(undefined, cutDiscovery);
        found = await withTimeout(
          discover(ctx, {
            mayReset: (kept) => discoveryMayReset(allowanceLeft(), perState, kept),
          }),
          config.timeoutMs,
          'state discovery',
          () => restoreWaitMs(ctx),
        );
        const left = used.map((p) => restorer.pageProblem(p)).find((p) => p !== undefined);
        if (left) {
          out.errors.push({
            url,
            state,
            viewport: viewport.name,
            engine: 'state-discovery',
            message: `states dropped: while it explored a replay of the step, ${left}`,
          });
          found = [];
        }
      } catch (err) {
        out.errors.push({
          url,
          state,
          viewport: viewport.name,
          engine: 'state-discovery',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        discovering = false;
        finished = true;
        for (const p of used) await restorer.release(p);
      }
      if (restorer.blocked > blockedBefore) {
        // The replay guard stopped what a candidate set off: states it would have led to weren't
        // seen, so discovery didn't finish here.
        (out.incompletePages ??= []).push({
          url,
          state,
          viewport: viewport.name,
          engine: STATES_ENGINE,
          reason: 'incomplete',
        });
      }
      for (const opened of found.slice(0, FLOW_MAX_STATES)) {
        if (allowanceLeft() < perState) {
          // Not enough replays left to scan this state with every engine: it isn't scanned.
          (out.incompletePages ??= []).push({
            url,
            state,
            viewport: viewport.name,
            engine: STATES_ENGINE,
            reason: 'cap',
          });
          break;
        }
        await scanOpenedState(opened, replay);
      }
    }

    /** One state found at the step, scanned on replays of it with the state re-opened. */
    async function scanOpenedState(
      opened: DiscoveredState,
      replay: () => Promise<Page | undefined>,
    ): Promise<void> {
      if (!restorer) return;
      const where = `${state}>${opened.id}`;
      const shared = await replay();
      if (!shared) return;
      const observations: Observation[] = [];
      try {
        if (!(await openState(shared, opened))) return;
        scanned.states.push(where);
        const view = ctxFor(shared, { observations, opened });
        for (const engine of plan.live.filter((e) => !e.readsObservations)) {
          await runEngine(engine, view, out, { config, log });
        }
        for (const engine of stateEngines) {
          const own = await runOnReplay(engine, replay, { state: opened, observations });
          if (own === 'no-page' || own === 'dropped') {
            (out.incompletePages ??= []).push({
              url,
              state: where,
              viewport: viewport.name,
              engine: engine.name,
              reason: own === 'no-page' ? 'cap' : 'incomplete',
            });
          }
        }
        for (const engine of plan.live.filter((e) => e.readsObservations)) {
          await runEngine(engine, view, out, { config, log });
        }
        const left = restorer.pageProblem(shared);
        if (left) {
          // The state's own page left the step: what read-only engines read there is dropped.
          out.findings = out.findings.filter((f) => f.page.state !== where);
          out.errors.push({
            url,
            state: where,
            viewport: viewport.name,
            engine: 'runner',
            message: `findings dropped: while it was scanned on a replay of the step, ${left}`,
          });
        }
      } finally {
        await restorer.release(shared);
      }
    }

    const enginesNotRun = [...new Set(notRun)];
    for (const engine of enginesNotRun) {
      // Joined checks were recorded with their rules above, and engines whose replay failed too.
      if (joinSteps.some((s) => (s.flowName ?? s.name) === engine)) continue;
      if (engine === TEXT_SPACING_JOURNEY) continue;
      const recorded = (out.incompletePages ?? []).some(
        (e) =>
          e.engine === engine &&
          e.state === state &&
          e.reason === 'incomplete' &&
          e.ruleId === undefined,
      );
      if (recorded) continue;
      (out.incompletePages ??= []).push({
        url,
        state,
        viewport: viewport.name,
        engine,
        reason: 'incomplete',
      });
    }
    // engine-states' entries on the step cover the states opened there (as `default` does on an
    // ordinary page).
    if (out.incompletePages)
      out.incompletePages = expandStatesIncomplete(out.incompletePages, scanned, state);
    // What exploring will always leave alone here, read without touching the page.
    const skippedControls =
      discover !== noStates
        ? await surveyFlowControls(live(page)()).catch((): SkippedControl[] => [])
        : [];
    const { findings, resolved } = resolveWithPasses(
      dropStateDuplicates(out.findings),
      out.passes ?? [],
    );
    return {
      ...out,
      resolved,
      findings: finalizeFindings(findings),
      enginesNotRun,
      skippedControls,
    };
  }

  return {
    config,
    session,
    engines,
    scanFlowStep,
    async scanUrl(url) {
      const out: PageScanResult = { findings: [], pages: [], errors: [], passes: [] };
      for (const viewport of config.viewports) await scanViewport(url, viewport, out);
      out.pages.push(...takeDocuments(engines));
      const passes = out.passes ?? [];
      // A control the 320 px Tab walk lost that engine-visual already reports as gone (F102)
      // becomes evidence on visual's finding instead of a second finding.
      // A container engine-at already reports at a scan viewport isn't reported again at 320 px.
      const folded = foldTabWalkLosses(dropNarrowDuplicates(out.findings));
      // Then the menus engine-states opens at 320 px settle or raise visual's question (#197).
      const menus = reflowMenus
        ? await reflowMenuPass(
            folded,
            reflowMenuPageDeps({ load: (u, v) => open(u, v), config, log }),
            { timeoutMs: config.timeoutMs, log },
          )
        : { findings: folded, resolved: [] };
      // A dark-scheme finding that repeats its light finding word for word is dropped (#504).
      const scroll = settleScrollRegions(
        mergeStateParityOverlaps(
          mergeOverlappingRules(dropSchemeDuplicates(dropStateDuplicates(menus.findings))),
        ),
        passes,
      );
      // A deterministic pass from a settling rule (ADR 0034) resolves an overlapping rule's
      // finding on the same target.
      const settled = settleOverlapsWithPasses(scroll.findings, scroll.passes);
      const { findings, resolved } = resolveWithPasses(settled.findings, scroll.passes);
      // One default-size target question per page view (#207), after everything that matches
      // findings and passes by selector.
      return {
        ...out,
        passes,
        resolved: [...menus.resolved, ...settled.resolved, ...resolved],
        findings: finalizeFindings(
          options.groupDefaultSizeTargets === false ? findings : groupDefaultSizeTargets(findings),
        ),
      };
    },
    async close() {
      // Engines that keep something for the whole scan (engine-ocr's worker thread) let it go.
      await Promise.all(engines.map((e) => e.close?.().catch(() => undefined)));
      if (ownSession) await session.close();
    },
  };
}

export interface ScanProgress {
  /** Pages finished so far. */
  done: number;
  /** Pages to scan (known after crawling). */
  total: number;
  /** The page about to be scanned; absent on the final call. */
  url?: string;
}

export interface ScanOptions extends ScannerOptions {
  targets: readonly string[];
  /**
   * Recorded flows given inline (flow objects or JSON text), replayed with the files named in
   * `config.flows.files` (ADR 0035). Flows run only when named here or there.
   */
  flows?: readonly unknown[];
  /** Where `${env:CLEAR_A11Y_FLOW_...}` placeholders are read from. Default: `process.env`. */
  flowEnv?: Readonly<Record<string, string | undefined>>;
  /** Called before each page and once at the end. Errors thrown here are ignored. */
  onProgress?: (progress: ScanProgress) => void;
  /** Stops the scan between pages (the page in progress finishes); `scan` then rejects. */
  signal?: AbortSignal;
}

export interface ScanUrlsOptions {
  /** Targets recorded in the result (default: `urls`). */
  targets?: readonly string[];
  onProgress?: (progress: ScanProgress) => void;
  signal?: AbortSignal;
  log?: Logger;
  /** Default: now. */
  startedAt?: string;
}

/**
 * Scans `urls` one after another with an open scanner and assembles the canonical ScanResult.
 * The scanner stays open (watch mode reuses it between runs).
 */
export async function scanUrls(
  scanner: Scanner,
  urls: readonly string[],
  options: ScanUrlsOptions = {},
): Promise<ScanResult> {
  const startedAt = options.startedAt ?? new Date().toISOString();
  const collected = await collectScan(scanner, urls, options);
  return toScanResult(collected, { startedAt, targets: options.targets ?? urls });
}

/** Findings, pages and errors from scanning a list of URLs with one scanner. */
export interface CollectedScan {
  findings: Finding[];
  pages: ScannedPage[];
  errors: ScanError[];
  resolved: ResolvedFinding[];
  /** AI "checked: sufficient" records (ADR 0017). */
  checked?: PassRecord[];
  /**
   * Opt-in families that were on but did not finish (`ScanResult.incompleteFamilies`, ADR 0026).
   * `toScanResult` also adds the families of failed engines in `errors`.
   */
  incompleteFamilies?: OptInFamily[];
  /** Page views an engine did not finish (`ScanResult.incompletePages`, ADR 0026). */
  incompletePages?: IncompletePage[];
}

/**
 * Scans `urls` one by one with `scanner`, reporting progress and honoring the abort signal.
 * Retest uses this directly: it compares the findings before it assembles the ScanResult.
 */
export async function collectScan(
  scanner: Scanner,
  urls: readonly string[],
  options: Pick<ScanUrlsOptions, 'onProgress' | 'signal' | 'log'> = {},
): Promise<CollectedScan> {
  const all: CollectedScan = { findings: [], pages: [], errors: [], resolved: [], checked: [] };
  const incompletePages: IncompletePage[] = [];
  const titleViews: PageTitleView[] = [];
  const pageLinks: PageLinksView[] = [];
  const controlNames: PageControlNames[] = [];
  const consistencyViews: PageConsistencyView[] = [];
  const formViews: PageFormView[] = [];
  const progress = (p: ScanProgress) => {
    try {
      options.onProgress?.(p);
    } catch {
      // A progress observer must not break the scan.
    }
  };
  for (const [i, url] of urls.entries()) {
    options.signal?.throwIfAborted();
    progress({ done: i, total: urls.length, url });
    (options.log ?? silentLogger).info(`scanning ${url}`);
    const r = await scanner.scanUrl(url);
    all.findings.push(...r.findings);
    all.pages.push(...r.pages);
    all.errors.push(...r.errors);
    all.resolved.push(...(r.resolved ?? []));
    titleViews.push(...(r.titleViews ?? []));
    pageLinks.push(...(r.pageLinks ?? []));
    controlNames.push(...(r.controlNames ?? []));
    consistencyViews.push(...(r.consistencyViews ?? []));
    formViews.push(...(r.formViews ?? []));
    all.checked?.push(...checkedRecords(r.passes ?? []));
    incompletePages.push(...(r.incompletePages ?? []));
  }
  progress({ done: urls.length, total: urls.length });
  // Engine hooks are cumulative: read once, after the last page.
  const incompleteFamilies = incompleteFamiliesOf(scanner.engines, {
    errors: all.errors,
    incompletePages,
  });
  // Titles compared across pages: shared titles, and one question per shared title (#203), then
  // what links on other scanned pages call each page, as evidence for its title (#203 lead 2).
  const titled = routeTitleCheckEnabled(scanner.engines)
    ? incomingLinkTitlePass(siteTitlePass(all.findings, titleViews), titleViews, pageLinks)
    : all.findings;
  // Blocks of links repeated across pages: raise or settle the bypass questions (#206).
  const bypass = repeatedBlockCheckEnabled(scanner.engines)
    ? repeatedBlockPass(titled, controlNames)
    : { findings: titled, resolved: [] };
  all.resolved.push(...bypass.resolved);
  // Link destinations the scan visited: evidence for link findings, and same-name questions
  // settled when the links open one page (#195). Only pages already scanned are used.
  const linked = routeTitleCheckEnabled(scanner.engines)
    ? linkDestinationPass(bypass.findings, titleViews)
    : { findings: bypass.findings, resolved: [] };
  all.resolved.push(...linked.resolved);
  // Navigation order, names and help compared across the pages of each site, then whether the
  // linked pages of each site offer a navigation block, search or site map (2.4.5) (#119).
  const consistent = consistencyCheckEnabled(scanner.engines)
    ? multipleWaysPass(siteConsistencyPass(linked.findings, consistencyViews), consistencyViews)
    : linked.findings;
  // Forms followed from the page they are on to the scanned page they submit to: information
  // asked again (3.3.7) and commitments with no review or undo (3.3.4) (#119).
  const findings = formJourneyCheckEnabled(scanner.engines)
    ? formJourneyPass(consistent, formViews)
    : consistent;
  return {
    ...all,
    findings: finalizeFindings(findings),
    ...(incompleteFamilies.length ? { incompleteFamilies } : {}),
    ...incompletePagesField(incompletePages),
  };
}

/** The canonical ScanResult for collected findings. */
export function toScanResult(
  collected: CollectedScan,
  meta: { startedAt: string; targets: readonly string[] },
): ScanResult {
  return {
    schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
    tool: { name: 'clear-a11y', version: VERSION },
    startedAt: meta.startedAt,
    finishedAt: new Date().toISOString(),
    targets: [...meta.targets],
    pages: collected.pages,
    findings: collected.findings,
    errors: collected.errors,
    summary: summarize(collected.findings, collected.resolved),
    resolved: collected.resolved,
    ...(collected.checked?.length ? { checked: collected.checked } : {}),
    ...incompleteFamiliesField(incompleteFamiliesOf([], collected, collected.incompleteFamilies)),
    ...incompletePagesField(collected.incompletePages),
  };
}

/** The URLs a scan covers: the targets, or (with `config.crawl.enabled`) what crawling finds. */
export async function plannedUrls(scanner: Scanner, targets: readonly string[]): Promise<string[]> {
  const { config } = scanner;
  return config.crawl.enabled
    ? crawl(
        { start: [...targets], ...config.crawl },
        browserLinkSource(scanner.session, config.timeoutMs),
        config.crawl.sitemap || config.crawl.robots
          ? browserTextSource(scanner.session, config.timeoutMs)
          : undefined,
      )
    : [...targets];
}

/**
 * Scans the targets (and, when `config.crawl.enabled`, same-origin pages linked from them), then
 * replays the recorded flows named in `config.flows.files` or `options.flows` (ADR 0035). Every
 * placeholder is resolved before the scan starts, and every value resolved is replaced with
 * `[redacted]` in the logs and in the result (ADR 0036, section 4).
 */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  const startedAt = new Date().toISOString();
  const config = resolveConfig(options.config);
  const named = config.flows.files.length > 0 || (options.flows?.length ?? 0) > 0;
  const flows = named
    ? await setupFlows({
        config,
        ...(options.flows ? { inline: options.flows } : {}),
        env: options.flowEnv ?? process.env,
      })
    : undefined;
  const log = flows
    ? redactingLogger(options.log ?? silentLogger, flows.redaction)
    : (options.log ?? silentLogger);
  for (const warning of flows?.warnings ?? []) log.warn(`flows: ${warning}`);
  const scanner = await createScanner({ ...options, log });
  const targets = [...options.targets, ...scanner.config.targets];
  try {
    const urls = await plannedUrls(scanner, targets);
    const collected = await collectScan(scanner, urls, {
      log,
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!flows) return toScanResult(collected, { startedAt, targets });
    // Flows run after the listed URLs and any crawl, and don't start a crawl (ADR 0035, section 5).
    const ran = await runFlows(scanner, flows, {
      allowedOrigins: flowAllowedOrigins(targets, config.flows.allowOrigins),
      log,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const merged: CollectedScan = {
      ...collected,
      findings: finalizeFindings([...collected.findings, ...ran.collected.findings]),
      pages: [...collected.pages, ...ran.collected.pages],
      errors: [...collected.errors, ...ran.collected.errors],
      resolved: [...collected.resolved, ...ran.collected.resolved],
      ...incompletePagesField([
        ...(collected.incompletePages ?? []),
        ...(ran.collected.incompletePages ?? []),
      ]),
    };
    const result = toScanResult(merged, { startedAt, targets });
    return redactScanResult({ ...result, flows: ran.runs }, flows.redaction);
  } finally {
    await scanner.close();
  }
}
