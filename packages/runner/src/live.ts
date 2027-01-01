import {
  createPageContext,
  guardHelpers,
  nullArtifactSink,
  silentLogger,
  VIEWPORTS,
  type ArtifactSink,
  type BrowserContext,
  type BrowserSession,
  type Engine,
  type Logger,
  type Observation,
  type Page,
} from '@clear-a11y/browser';
import {
  incompletePagesField,
  resolveConfig,
  resolveWithPasses,
  type ClearA11yConfigInput,
  type OptInFamily,
  type Viewport,
} from '@clear-a11y/core';
import { ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';
import {
  dropStateDuplicates,
  finalizeFindings,
  groupDefaultSizeTargets,
  mergeOverlappingRules,
  settleOverlapsWithPasses,
} from './dedupe.js';
import { settleScrollRegions } from './scroll-regions.js';
import { createEngines } from './engines.js';
import { attachImageText } from './ocr.js';
import { incompleteFamiliesField, incompleteFamiliesOf } from './incomplete-families.js';
import { runEngine, takeDocuments } from './run-engine.js';
import { createScanner, MAX_OBSERVATIONS, type PageScanResult } from './scan.js';

export interface LivePageScanOptions {
  config?: ClearA11yConfigInput;
  /** Limit to these engine keys (static, voice, keyboard, ...). Default: every enabled engine. */
  only?: readonly string[];
  /** Explicit engines (tests). Defaults to the registry filtered by config and `only`. */
  engines?: Engine[];
  /**
   * Also run the engines that interact with the page (keyboard, states, visual, at, widgets,
   * personas). They never touch the live page: each gets a new page (tab) in the same browser
   * context, so cookies and storage carry over, loaded fresh at the live page's URL. Default false.
   */
  interactive?: boolean;
  /** Name of the live page's state in findings, e.g. "cart-open". Default "default". */
  state?: string;
  /**
   * With `interactive`: run the interactive engines in a browser the scanner launches itself,
   * signed in with this Playwright storage-state file, instead of new tabs in the live page's
   * context. For hosts that must never open tabs in the user's browser (the Chrome extension
   * bridge, ADR 0027). The caller owns and deletes the file.
   */
  isolatedStorageState?: string;
  /**
   * Set to false to take no screenshots on the live page itself. A screenshot pauses the page's CSS
   * animations (looping ones restart) and briefly resizes the page to its full height, which a host
   * scanning the user's own tab must not do (the Chrome extension bridge, ADR 0027). Interactive
   * engines run elsewhere and are not affected. Default true.
   */
  screenshotsInPlace?: boolean;
  artifacts?: ArtifactSink;
  log?: Logger;
}

export interface LivePageScanResult extends PageScanResult {
  url: string;
  state: string;
  viewport: Viewport;
  /**
   * Opt-in families that were on but did not finish (`ScanResult.incompleteFamilies`, ADR 0026):
   * the engines' hooks plus the families of failed engines. Omitted when there are none.
   */
  incompleteFamilies?: OptInFamily[];
}

/** Engines split by whether they may run on a page someone else is using. */
export function splitEngines(engines: readonly Engine[]): {
  inPlace: Engine[];
  interactive: Engine[];
} {
  return {
    inPlace: engines.filter((e) => e.mutatesPage === false),
    interactive: engines.filter((e) => e.mutatesPage !== false),
  };
}

/** "desktop", "mobile" or "reflow" when the size matches one of ours, otherwise "1280x720". */
export function viewportName(size: { width: number; height: number }): string {
  const known = Object.values(VIEWPORTS).find(
    (v) => v.width === size.width && v.height === size.height,
  );
  return known?.name ?? `${size.width}x${size.height}`;
}

/** The page's viewport, measured from the window when the context has no fixed viewport. */
export async function viewportOf(page: Page): Promise<Viewport> {
  const size =
    page.viewportSize() ??
    (await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })));
  return { name: viewportName(size), width: size.width, height: size.height };
}

/**
 * A BrowserSession over someone else's browser context: `newPage` opens a new tab in that context
 * (same cookies and storage), sized to the viewport, and `close` leaves the context open.
 */
export function contextSession(context: BrowserContext): BrowserSession {
  return {
    // Only the scanner's owner reads `browser`; a persistent context has none, and nothing on the
    // live-scan path uses it.
    browser: context.browser() as BrowserSession['browser'],
    async newPage(viewport) {
      const page = await context.newPage();
      try {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        // Per page: the user's own pages keep their media settings.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        // Per page too, before the first navigation: the helpers go in before the page's scripts
        // (#529), without adding a script to the user's other pages.
        await guardHelpers(page);
      } catch (err) {
        await page.close().catch(() => undefined);
        throw err;
      }
      return { page, context, close: () => page.close() };
    },
    async close() {
      // The context belongs to the caller.
    },
  };
}

/**
 * Chooses where the interactive engines run: new tabs in the live page's context, or (with an
 * isolated storage-state file) a browser the scanner launches itself, signed in with that file.
 */
export function interactiveScannerOptions(input: {
  config: ClearA11yConfigInput;
  context: BrowserContext;
  isolatedStorageState?: string;
}): { config: ClearA11yConfigInput; session?: BrowserSession } {
  if (!input.isolatedStorageState) {
    return { config: input.config, session: contextSession(input.context) };
  }
  return {
    config: {
      ...input.config,
      auth: { ...input.config.auth, storageState: input.isolatedStorageState },
    },
  };
}

/**
 * Scans a page someone else is driving (a Playwright test) without disturbing it: engines that
 * only read the page run on it as it is, in its current state and with its login. With
 * `interactive`, the engines that press keys, click or resize run on new tabs of the same context.
 */
export async function scanLivePage(
  page: Page,
  options: LivePageScanOptions = {},
): Promise<LivePageScanResult> {
  const log = options.log ?? silentLogger;
  const artifacts = options.artifacts ?? nullArtifactSink;
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => undefined);
  const viewport = await viewportOf(page);
  const configInput: ClearA11yConfigInput = { ...options.config, viewports: [viewport] };
  const config = resolveConfig(configInput);
  const engines = options.engines ?? createEngines(config, options.only);
  const { inPlace, interactive } = splitEngines(engines);
  const inPlaceConfig =
    options.screenshotsInPlace === false
      ? { ...config, output: { ...config.output, screenshots: false } }
      : config;
  const url = page.url();
  const state = options.state ?? 'default';

  const out: PageScanResult = {
    findings: [],
    pages: [
      {
        url,
        viewport: viewport.name,
        states: [state],
        title: await page.title().catch(() => ''),
      },
    ],
    errors: [],
    passes: [],
    resolved: [],
  };
  // Observations (ADR 0018) are shared by the in-place engines; engines that read them run last.
  const observations: Observation[] = [];
  const ordered = [
    ...inPlace.filter((e) => !e.readsObservations),
    ...inPlace.filter((e) => e.readsObservations),
  ];
  for (const engine of ordered) {
    await runEngine(
      engine,
      (recordPass, reportIncomplete) =>
        createPageContext({
          page,
          url,
          viewport,
          config: inPlaceConfig,
          state,
          artifacts,
          log,
          recordPass,
          reportIncomplete,
          recordObservation: (o) => {
            if (observations.length < MAX_OBSERVATIONS) observations.push(o);
          },
          observations: () => observations,
        }),
      out,
      { config, log },
    );
  }
  out.pages.push(...takeDocuments(inPlace));

  if (options.interactive && interactive.length) {
    const scanner = await createScanner({
      ...interactiveScannerOptions({
        config: configInput,
        context: page.context(),
        ...(options.isolatedStorageState
          ? { isolatedStorageState: options.isolatedStorageState }
          : {}),
      }),
      engines: interactive,
      states: interactive.some((e) => e.name === STATES_ENGINE),
      // Grouped below, once axe's in-place findings are merged and settled by selector.
      groupDefaultSizeTargets: false,
      artifacts,
      log,
    });
    try {
      const fresh = await scanner.scanUrl(url);
      out.findings.push(...fresh.findings);
      out.errors.push(...fresh.errors);
      out.passes?.push(...(fresh.passes ?? []));
      out.pages.push(...fresh.pages);
      out.resolved?.push(...(fresh.resolved ?? []));
      // The names of the page's links and controls, read on the fresh load (default state) when
      // engine-keyboard runs: the Playwright reporter compares blocks across tests with them
      // (`repeatedBlockPass`, 2.4.1, #206).
      if (fresh.controlNames?.length) out.controlNames = [...fresh.controlNames];
      if (fresh.incompletePages?.length)
        (out.incompletePages ??= []).push(...fresh.incompletePages);
    } finally {
      await scanner.close();
    }
  }

  // The words engine-ocr read in images go with at/image-of-text findings (ADR 0037), and its
  // worker thread is let go: a live scan is one page.
  attachImageText(out.findings, observations);
  await Promise.all(inPlace.map((e) => e.close?.().catch(() => undefined)));

  const passes = out.passes ?? [];
  const scroll = settleScrollRegions(
    mergeOverlappingRules(dropStateDuplicates(out.findings)),
    passes,
  );
  const settled = settleOverlapsWithPasses(scroll.findings, scroll.passes);
  const { findings, resolved } = resolveWithPasses(settled.findings, scroll.passes);
  const incompleteFamilies = incompleteFamiliesOf(engines, out);
  return {
    ...out,
    passes,
    resolved: [...(out.resolved ?? []), ...settled.resolved, ...resolved],
    findings: finalizeFindings(groupDefaultSizeTargets(findings)),
    url,
    state,
    viewport,
    ...incompleteFamiliesField(incompleteFamilies),
    ...incompletePagesField(out.incompletePages),
  };
}
