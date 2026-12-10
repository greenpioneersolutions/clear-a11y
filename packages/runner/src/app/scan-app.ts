import { join } from 'node:path';
import { fileArtifactSink, nullArtifactSink, silentLogger } from '@clear-a11y/browser';
import {
  checkedRecords,
  PassRecordSchema,
  resolveWithPasses,
  type ClearA11yConfig,
  type Finding,
  type IncompletePage,
  type PassRecord,
  type ScanError,
  type ScannedPage,
  type ScanResult,
  type SourceLocation,
} from '@clear-a11y/core';
import {
  appiumStatus,
  appScreenUrl,
  captureScreen,
  openSession,
  platformFromApp,
  saveCapture,
  type ArtifactSink,
  type CaptureOptions,
  type DeviceSession,
  type Logger,
  type NativeEngine,
  type NativePassInput,
  type Platform,
  type ScreenCapture,
  type ScreenContext,
  type SessionOptions,
} from '@clear-a11y/device';
import { confirmNativeFindings } from '@clear-a11y/engine-native';
import { mapNativeFindingsToSource, mapTestIds } from '@clear-a11y/repo';
import { dropStateDuplicates, finalizeFindings } from '../dedupe.js';
import { incompleteFamiliesOf } from '../incomplete-families.js';
import { createIncompleteRecorder } from '../incomplete-recorder.js';
import { toScanResult } from '../scan.js';
import { withTimeout } from '../timeout.js';
import { nativeEngines } from './engines.js';
import { exploreScreen, openScreen, type CaptureFn } from './explore.js';
import { screensFromConfig, type AppScreen } from './screens.js';

export interface AppScanOptions {
  /** Uses `config.native` (appId, app, platform, appiumUrl, screens, ...). */
  config: ClearA11yConfig;
  /** Report folder for evidence crops. */
  outDir?: string;
  log?: Logger;
  /** Called after each screen is scanned. */
  onScreen?: (screen: string, findings: number) => void;
  signal?: AbortSignal;
  /** Test seam. Default: `openSession` from @clear-a11y/device. */
  openSession?: (options: SessionOptions) => Promise<DeviceSession>;
  /**
   * Also writes each screen's default capture to `<recordDir>/<platform>/<screen>/` (see
   * `saveCapture`), so it can be scanned again later with `scanCaptures`, without a device.
   */
  recordDir?: string;
  /** Called with each capture the engines check, and its state ('default' or explored). */
  onCapture?: (capture: ScreenCapture, state: string) => void;
}

export interface CaptureScanOptions {
  config: ClearA11yConfig;
  log?: Logger;
  outDir?: string;
  /** `ScanResult.targets`. Default: the app ids of the captures. */
  targets?: readonly string[];
  startedAt?: string;
}

/** Screen reader swipes per screen when `native.screenReader` is on. */
export const SCREEN_READER_STOPS = 40;

/**
 * The state of captures reached by exploring ("tap:id=open_menu"). Captures not in the map are
 * the default state. Internal: recordings and test adapters only ever hand in default captures.
 */
const exploredStates = new WeakMap<ScreenCapture, string>();

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** What `captureScreen` captures on each screen, from `config.native` and the platform. */
export function captureOptionsFor(
  native: ClearA11yConfig['native'],
  platform: Platform,
): CaptureOptions {
  return {
    fontScales: native.fontScales,
    orientation: native.orientation,
    // Keyboard walks need a hardware Tab key: Android only.
    keyboard: platform === 'android' && native.keyboard,
    maxTabStops: native.maxTabStops,
    // performAccessibilityAudit is an XCUITest feature: iOS only.
    audit: platform === 'ios' && native.audit,
    // TalkBack confirmation: Android only.
    screenReaderStops: platform === 'android' && native.screenReader ? SCREEN_READER_STOPS : 0,
  };
}

interface CaptureCollector {
  /** Runs the native engines on one capture; returns how many findings it produced. */
  add(capture: ScreenCapture): Promise<number>;
  error(error: ScanError): void;
  /** Lists a screen that could not be captured. */
  page(page: ScannedPage): void;
  finish(meta: { startedAt: string; targets: readonly string[] }): ScanResult;
}

function createCollector(options: {
  config: ClearA11yConfig;
  log: Logger;
  outDir?: string;
  onCapture?: (capture: ScreenCapture, state: string) => void;
}): CaptureCollector {
  const { config, log } = options;
  const engines: NativeEngine[] = nativeEngines(config);
  const artifacts: ArtifactSink =
    options.outDir && config.output.screenshots
      ? fileArtifactSink(options.outDir)
      : nullArtifactSink;
  const findings: Finding[] = [];
  const errors: ScanError[] = [];
  const passes: PassRecord[] = [];
  const incompletePages: IncompletePage[] = [];
  const pages = new Map<string, ScannedPage>();
  let sourceIds: Promise<ReadonlyMap<string, SourceLocation>> | undefined;

  const pageKey = (url: string, viewport: string): string => JSON.stringify([url, viewport]);
  const pageOf = (url: string, viewport: string): ScannedPage => {
    let page = pages.get(pageKey(url, viewport));
    if (!page) {
      page = { url, viewport, states: [] };
      pages.set(pageKey(url, viewport), page);
    }
    return page;
  };

  // testID -> source location, read once per scan (only when `native.sourceRoot` is set).
  const loadSourceIds = (root: string): Promise<ReadonlyMap<string, SourceLocation>> =>
    (sourceIds ??= mapTestIds(root).catch((err: unknown) => {
      const message = errorMessage(err);
      log.warn('could not map testIDs to source', { root, message });
      errors.push({
        url: root,
        state: 'default',
        viewport: 'none',
        engine: 'source-map',
        message: `could not map testIDs to source: ${message}`,
      });
      return new Map<string, SourceLocation>();
    }));

  async function runNativeEngine(
    engine: NativeEngine,
    capture: ScreenCapture,
    state: string,
  ): Promise<Finding[]> {
    // Passes and reports are tagged with the engine the runner called, so an engine can't speak for
    // another. Calls arriving after the engine settled (it timed out and kept running) are ignored.
    let open = true;
    const view = { url: capture.url, state, viewport: capture.device };
    const recorder = createIncompleteRecorder({
      engine: engine.name,
      log,
      push: (entry) => {
        incompletePages.push(entry);
      },
    });
    const recordPass = (pass: NativePassInput): void => {
      if (!open) return;
      const record = PassRecordSchema.safeParse({
        ...pass,
        engine: engine.name,
        page: view,
      });
      if (record.success) passes.push(record.data);
      else log.debug(`${engine.name}: invalid pass record ignored`, { pass });
    };
    const ctx: ScreenContext = {
      capture,
      state,
      config,
      log,
      artifacts,
      recordPass,
      reportIncomplete: (reason, opts) => recorder.report(view, reason, opts),
    };
    try {
      return await withTimeout(engine.run(ctx), config.timeoutMs, engine.name);
    } catch (err) {
      const message = errorMessage(err);
      log.warn(`${engine.name} failed`, { url: capture.url, state, message });
      errors.push({
        url: capture.url,
        state,
        viewport: capture.device,
        engine: engine.name,
        message,
      });
      return [];
    } finally {
      open = false;
      recorder.close();
    }
  }

  return {
    async add(capture) {
      const state = exploredStates.get(capture) ?? 'default';
      const page = pageOf(capture.url, capture.device);
      if (!page.states.includes(state)) page.states.push(state);
      options.onCapture?.(capture, state);
      let found: Finding[] = [];
      for (const engine of engines) found.push(...(await runNativeEngine(engine, capture, state)));
      if (capture.spoken) found = confirmNativeFindings(found, capture.spoken);
      const root = config.native.sourceRoot;
      if (root) found = mapNativeFindingsToSource(found, await loadSourceIds(root));
      findings.push(...found);
      return found.length;
    },
    error(error) {
      errors.push(error);
    },
    page(page) {
      pages.set(pageKey(page.url, page.viewport), page);
    },
    finish(meta) {
      const { findings: kept, resolved } = resolveWithPasses(dropStateDuplicates(findings), passes);
      return toScanResult(
        {
          findings: finalizeFindings(kept),
          pages: [...pages.values()],
          errors,
          resolved,
          checked: checkedRecords(passes),
          // The native AI engine's hook, read once, and the family of every engine that reported a
          // gap (decision 46); failed engines are added by toScanResult.
          incompleteFamilies: incompleteFamiliesOf(engines, { errors: [], incompletePages }),
          incompletePages,
        },
        meta,
      );
    },
  };
}

function unknownPlatformMessage(app: string | undefined): string {
  return app
    ? `Cannot tell the platform of ${app}: set native.platform to "android" or "ios", or use an .apk, .aab, .app or .ipa build.`
    : 'Cannot tell the platform: set native.platform to "android" or "ios", or native.app to an .apk, .aab, .app or .ipa build.';
}

/**
 * Scans a native app (ADR 0028): opens an Appium session, visits each screen in
 * `config.native.screens` (or the launch screen), captures it and runs the native engines.
 * A screen that fails or times out (`native.timeoutMs`) is recorded as an error and the scan
 * moves on. The session is always closed, also when the scan fails or is aborted (`signal`,
 * checked between screens).
 */
export async function scanApp(options: AppScanOptions): Promise<ScanResult> {
  const startedAt = new Date().toISOString();
  const { config } = options;
  const native = config.native;
  const log: Logger = options.log ?? silentLogger;
  const appId = native.appId;
  if (!appId) {
    throw new Error('native.appId is required: the Android package name or iOS bundle id');
  }
  const platform = native.platform ?? platformFromApp(native.app);
  if (!platform) throw new Error(unknownPlatformMessage(native.app));
  const status = await appiumStatus(native.appiumUrl);
  if (!status.ok) throw new Error(status.reason);
  options.signal?.throwIfAborted();

  const screens = screensFromConfig(native);
  const captureOptions = captureOptionsFor(native, platform);
  const collector = createCollector({
    config,
    log,
    ...(options.outDir ? { outDir: options.outDir } : {}),
    ...(options.onCapture ? { onCapture: options.onCapture } : {}),
  });
  // Exploring captures each new screen under the same per-screen time limit.
  const captureExplored: CaptureFn = (session, screen) =>
    withTimeout(
      captureScreen(session, screen, captureOptions),
      native.timeoutMs,
      `capturing ${screen.name}`,
    );
  const visit = async (session: DeviceSession, screen: AppScreen): Promise<ScreenCapture> => {
    await openScreen(session, screen);
    return captureScreen(session, screen, captureOptions);
  };
  const notify = (screen: string, count: number): void => {
    try {
      options.onScreen?.(screen, count);
    } catch {
      // A progress observer must not break the scan.
    }
  };

  const session = await (options.openSession ?? openSession)({
    appiumUrl: native.appiumUrl,
    platform,
    appId,
    ...(native.app ? { app: native.app } : {}),
    ...(native.device ? { device: native.device } : {}),
    timeoutMs: native.timeoutMs,
    log,
  });
  try {
    for (const screen of screens) {
      options.signal?.throwIfAborted();
      const url = appScreenUrl(appId, screen.name);
      log.info(`scanning ${url}`);
      let captured: ScreenCapture;
      try {
        captured = await withTimeout(
          visit(session, screen),
          native.timeoutMs,
          `screen ${screen.name}`,
        );
      } catch (err) {
        const message = errorMessage(err);
        log.warn(`could not capture ${url}`, { message });
        collector.error({
          url,
          state: 'default',
          viewport: session.device,
          engine: 'device',
          message,
        });
        collector.page({ url, viewport: session.device, states: [], error: message });
        notify(screen.name, 0);
        continue;
      }
      if (options.recordDir) {
        const dir = join(options.recordDir, platform, screen.name);
        await saveCapture(dir, captured).catch((err: unknown) => {
          const message = errorMessage(err);
          log.warn(`could not record ${url}`, { dir, message });
          collector.error({
            url,
            state: 'default',
            viewport: session.device,
            engine: 'record',
            message: `could not record the capture in ${dir}: ${message}`,
          });
        });
      }
      let count = await collector.add(captured);
      if (native.explore.enabled) {
        const explored = await exploreScreen(
          session,
          screen,
          captured,
          native.explore,
          captureExplored,
        );
        for (const e of explored.errors) {
          collector.error({
            url,
            state: e.state,
            viewport: session.device,
            engine: 'explore',
            message: e.message,
          });
        }
        for (const found of explored.found) {
          exploredStates.set(found.capture, found.state);
          count += await collector.add(found.capture);
        }
      }
      notify(screen.name, count);
    }
  } finally {
    await session.close().catch((err: unknown) => {
      log.warn('could not close the device session', { message: errorMessage(err) });
    });
  }
  return collector.finish({ startedAt, targets: [appId] });
}

/**
 * Runs the native engines on screens that were already captured (recordings, test adapters)
 * and returns a ScanResult like any other scan. No device needed.
 */
export async function scanCaptures(
  captures: readonly ScreenCapture[],
  options: CaptureScanOptions,
): Promise<ScanResult> {
  const startedAt = options.startedAt ?? new Date().toISOString();
  const collector = createCollector({
    config: options.config,
    log: options.log ?? silentLogger,
    ...(options.outDir ? { outDir: options.outDir } : {}),
  });
  for (const capture of captures) await collector.add(capture);
  return collector.finish({
    startedAt,
    targets: options.targets ?? [...new Set(captures.map((c) => c.appId))],
  });
}
