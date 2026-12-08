import type { Rect } from '@clear-a11y/core';
import type {
  DeviceSession,
  ExecFn,
  Logger,
  Orientation,
  Platform,
  PlatformAuditIssue,
  SessionOptions,
} from '../types.js';
import {
  adbArgs,
  defaultExec,
  iosContentSize,
  isUnsupportedCommandError,
  parseTalkBackSpeech,
  platformAuditIssues,
  sleep,
  swipeRightArgs,
  TALKBACK_SERVICE,
} from './controls.js';
import { trimTrailingSlashes } from './platform.js';
import { asRecord, createWebDriverClient, isRecord, type WebDriverClient } from './webdriver.js';

export type AppiumStatus = { ok: true; version: string } | { ok: false; reason: string };

const STATUS_TIMEOUT_MS = 10_000;
/** Settling: poll page source every 300 ms until two in a row match, for at most 3 s. */
const SETTLE_POLL_MS = 300;
const SETTLE_MAX_MS = 3_000;
/** Upper limit on waiting for a freshly launched app to draw its first screen (JS bundles load slowly). */
const APP_READY_MAX_MS = 20_000;

/**
 * True when the page source shows the app's own content: an element with text or an accessible
 * label that belongs to the app (Android: `package` is the app id). A launching app shows a blank
 * window or splash first, and deep links sent before its UI is up can be lost.
 */
export function hasAppContent(xml: string, platform: Platform, appId: string): boolean {
  for (const match of xml.matchAll(/<[A-Za-z][^<>]*>/g)) {
    const tag = match[0];
    const named = [...tag.matchAll(/\b(?:text|content-desc|label)="([^"]*)"/g)].some(
      (attr) => (attr[1] ?? '').trim() !== '',
    );
    if (!named) continue;
    if (platform === 'ios') {
      if (!/XCUIElementTypeApplication/.test(tag)) return true;
      continue;
    }
    if (tag.includes(`package="${appId}"`)) return true;
  }
  return false;
}
/** Android: a density of 160 dpi is one pixel per dp. */
const ANDROID_BASE_DENSITY = 160;
const KEYCODE_TAB = 61;
const TALKBACK_START_MS = 1_000;
const TALKBACK_PAUSE_MS = 600;

const noop = (): void => undefined;
const silentLog: Logger = { debug: noop, info: noop, warn: noop, error: noop };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Checks that an Appium server answers at `appiumUrl`. Never throws. */
export async function appiumStatus(
  appiumUrl: string,
  fetchFn?: typeof fetch,
): Promise<AppiumStatus> {
  const url = trimTrailingSlashes(appiumUrl);
  try {
    const client = createWebDriverClient(url, fetchFn ?? fetch, STATUS_TIMEOUT_MS);
    const value = await client.get('/status');
    const status = asRecord(value);
    if (status['ready'] === false) {
      const raw = status['message'];
      const message = typeof raw === 'string' && raw !== '' ? raw : 'not ready';
      return {
        ok: false,
        reason: `Appium at ${url} is not ready yet (${message}). Wait for it to finish starting, then try again.`,
      };
    }
    const build = asRecord(status['build']);
    const raw = build['version'];
    const version = typeof raw === 'string' && raw !== '' ? raw : 'unknown';
    return { ok: true, version };
  } catch (error) {
    return {
      ok: false,
      reason: `Appium is not answering at ${url} (${errorMessage(error)}). Start it with \`npx appium\`.`,
    };
  }
}

/** The `alwaysMatch` capabilities for a new session. */
function sessionCapabilities(options: SessionOptions): Record<string, unknown> {
  const caps: Record<string, unknown> =
    options.platform === 'android'
      ? {
          platformName: 'Android',
          'appium:automationName': 'UiAutomator2',
          'appium:noReset': true,
          'appium:disableWindowAnimation': true,
          'appium:newCommandTimeout': 300,
        }
      : {
          platformName: 'iOS',
          'appium:automationName': 'XCUITest',
          'appium:bundleId': options.appId,
          'appium:noReset': true,
          'appium:newCommandTimeout': 300,
        };
  if (options.app) caps['appium:app'] = options.app;
  if (options.device) caps['appium:deviceName'] = options.device;
  return caps;
}

/** A field as a non-empty string (numbers are converted), or undefined. */
function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number') return String(value);
  return undefined;
}

/** A returned capability, with or without the `appium:` prefix. */
function capability(caps: Record<string, unknown>, name: string): string | undefined {
  return stringField(caps, name) ?? stringField(caps, `appium:${name}`);
}

function deviceLabel(name: string, os: string, version: string | undefined): string {
  return version ? `${name} (${os} ${version})` : `${name} (${os})`;
}

function rectSize(value: unknown): { width: number; height: number } {
  const { width, height } = asRecord(value);
  if (typeof width !== 'number' || typeof height !== 'number') {
    throw new Error('Appium: window/rect returned no width and height');
  }
  return { width, height };
}

/**
 * Starts an Appium session on the app (UiAutomator2 on Android, XCUITest on iOS) and returns
 * controls for it. Needs a running Appium 3 server with the matching driver; text size and
 * screen reader controls also need `adb` (Android) or `xcrun simctl` (iOS simulators).
 */
/**
 * Starting a session can take far longer than any other request: the first XCUITest session on
 * a machine builds and installs WebDriverAgent, which takes several minutes on CI runners.
 */
export const SESSION_START_MIN_MS = 600_000;

/** A request that gave up waiting: our own timeout, or Node fetch's limit for response headers. */
export function isTimeout(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e instanceof Error && depth < 5; depth++) {
    const code = (e as { code?: unknown }).code;
    if (e.name === 'TimeoutError' || e.name === 'HeadersTimeoutError') return true;
    if (code === 'UND_ERR_HEADERS_TIMEOUT') return true;
    e = e.cause;
  }
  return false;
}

/** The timeout for the new-session request: at least `SESSION_START_MIN_MS`; 0 stays "none". */
export function sessionStartTimeout(timeoutMs: number): number {
  return timeoutMs > 0 ? Math.max(timeoutMs, SESSION_START_MIN_MS) : timeoutMs;
}

export async function openSession(options: SessionOptions): Promise<DeviceSession> {
  const { platform, appId, timeoutMs } = options;
  const log = options.log ?? silentLog;
  const exec: ExecFn = options.exec ?? defaultExec;
  const client: WebDriverClient = createWebDriverClient(
    options.appiumUrl,
    options.fetch ?? fetch,
    timeoutMs,
  );
  const android = platform === 'android';
  const now = options.now ?? Date.now;
  /**
   * True while a wait that started at `start` and has slept `slept` ms is under `maxMs`. Real time
   * counts, not only the sleeps: each poll also waits on Appium, which is slow on a busy device.
   */
  const within = (start: number, slept: number, maxMs: number): boolean =>
    slept < maxMs && now() - start < maxMs;

  let created: Awaited<ReturnType<WebDriverClient['newSession']>>;
  try {
    created = await client.newSession(sessionCapabilities(options), {
      timeoutMs: sessionStartTimeout(timeoutMs),
    });
  } catch (error) {
    if (platform === 'ios' && isTimeout(error)) {
      throw new Error(
        `${errorMessage(error)}. The first iOS session on a machine builds WebDriverAgent, which can take longer than a request may wait: run the scan again once Appium has finished building it.`,
        { cause: error },
      );
    }
    throw error;
  }
  const base = `/session/${created.id}`;
  const caps = created.capabilities;
  const udid = capability(caps, 'udid') ?? capability(caps, 'deviceUDID');
  /** The app id argument of Appium's app management commands. */
  const appArg = android ? { appId } : { bundleId: appId };

  let deviceInfo: Record<string, unknown> = {};
  let device: string;
  try {
    if (android) {
      await client.execute('mobile: activateApp', { appId });
      const info = await client.execute('mobile: deviceInfo');
      deviceInfo = asRecord(info);
      device = deviceLabel(
        stringField(deviceInfo, 'model') ?? capability(caps, 'deviceName') ?? 'Android device',
        'Android',
        stringField(deviceInfo, 'platformVersion') ?? capability(caps, 'platformVersion'),
      );
    } else {
      device = deviceLabel(
        capability(caps, 'deviceName') ?? options.device ?? 'iOS device',
        'iOS',
        capability(caps, 'platformVersion'),
      );
    }
  } catch (error) {
    await client.delete(base).catch(noop);
    throw error;
  }

  const run = (command: string, args: readonly string[]) => exec(command, args, { timeoutMs });
  const adb = (args: readonly string[]) => run('adb', adbArgs(udid, args));

  let cachedScale: number | undefined;
  async function scale(): Promise<number> {
    if (cachedScale !== undefined) return cachedScale;
    if (android) {
      const density = Number(deviceInfo['displayDensity']);
      if (!(density > 0)) throw new Error('Appium: mobile: deviceInfo returned no displayDensity');
      cachedScale = density / ANDROID_BASE_DENSITY;
    } else {
      const info = await client.execute('mobile: deviceScreenInfo');
      const value = isRecord(info) ? Number(info['scale']) : Number.NaN;
      if (!(value > 0)) throw new Error('Appium: mobile: deviceScreenInfo returned no scale');
      cachedScale = value;
    }
    return cachedScale;
  }

  async function source(): Promise<string> {
    const value = await client.get(`${base}/source`);
    if (typeof value !== 'string') throw new Error('Appium: source did not return XML text');
    return value;
  }

  /** Waits until two consecutive page sources match, polling every 300 ms for at most 3 s. */
  async function settle(start?: string): Promise<void> {
    let previous = start ?? (await source());
    const began = now();
    for (let slept = 0; within(began, slept, SETTLE_MAX_MS); slept += SETTLE_POLL_MS) {
      await sleep(SETTLE_POLL_MS);
      const next = await source();
      if (next === previous) return;
      previous = next;
    }
  }

  /**
   * After an action that navigates (a deep link): waits until the page source differs from
   * `before` (at most 3 s, so a link to the screen already shown costs only that), then settles.
   * Settling alone can return before the app has started to navigate.
   */
  async function settleAfterChange(before: string): Promise<void> {
    const began = now();
    for (let slept = 0; within(began, slept, SETTLE_MAX_MS); slept += SETTLE_POLL_MS) {
      await sleep(SETTLE_POLL_MS);
      const next = await source();
      if (next !== before) return settle(next);
    }
  }

  /** After launching the app: waits for its own content (at most 20 s), then settles. */
  async function waitForApp(): Promise<void> {
    const began = now();
    for (let slept = 0; within(began, slept, APP_READY_MAX_MS); slept += SETTLE_POLL_MS) {
      const xml = await source();
      if (hasAppContent(xml, platform, appId)) return settle(xml);
      await sleep(SETTLE_POLL_MS);
    }
    options.log?.warn(
      `${appId} showed no content after ${APP_READY_MAX_MS / 1000} s; scanning anyway`,
    );
  }

  async function applyFontScale(value: number): Promise<void> {
    if (android) {
      await adb(['shell', 'settings', 'put', 'system', 'font_scale', String(value)]);
    } else {
      await run('xcrun', ['simctl', 'ui', udid ?? 'booted', 'content_size', iosContentSize(value)]);
    }
  }

  /**
   * Android: writes the rotation settings with adb. UiAutomator2's W3C rotation skips the request
   * when the screen already shows the asked orientation, so after an app that locks portrait has
   * refused landscape, asking for portrait left the device set to landscape and the next screen
   * opened rotated. The settings apply either way; an app that locks its orientation keeps it.
   */
  /** Android auto-rotate as it was before the first rotation ("0" or "1"), restored on close. */
  let autoRotate: string | undefined;
  async function applyOrientation(orientation: Orientation): Promise<void> {
    if (android) {
      if (autoRotate === undefined) {
        const { stdout } = await adb([
          'shell',
          'settings',
          'get',
          'system',
          'accelerometer_rotation',
        ]);
        autoRotate = stdout.trim() === '1' ? '1' : '0';
      }
      await adb(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0']);
      await adb([
        'shell',
        'settings',
        'put',
        'system',
        'user_rotation',
        orientation === 'landscape' ? '1' : '0',
      ]);
      return;
    }
    await client.post(`${base}/orientation`, {
      orientation: orientation === 'landscape' ? 'LANDSCAPE' : 'PORTRAIT',
    });
  }

  let auditUnsupported = false;
  let closed = false;

  try {
    await waitForApp();
  } catch (error) {
    await client.delete(base).catch(noop);
    throw error;
  }

  return {
    platform,
    appId,
    device,
    scale,
    async windowSize() {
      const factor = android ? await scale() : 1;
      const size = rectSize(await client.get(`${base}/window/rect`));
      return { width: size.width / factor, height: size.height / factor };
    },
    source,
    async screenshot() {
      const value = await client.get(`${base}/screenshot`);
      if (typeof value !== 'string') {
        throw new Error('Appium: screenshot did not return base64 data');
      }
      return new Uint8Array(Buffer.from(value, 'base64'));
    },
    async openDeepLink(url: string) {
      const before = await source();
      await client.execute(
        'mobile: deepLink',
        android ? { url, package: appId } : { url, bundleId: appId },
      );
      await settleAfterChange(before);
    },
    async relaunch() {
      await client.execute('mobile: terminateApp', appArg);
      await client.execute('mobile: activateApp', appArg);
      await waitForApp();
    },
    async setFontScale(value: number) {
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`Text size must be a positive number, got ${value}`);
      }
      await applyFontScale(value);
      await settle();
    },
    async setOrientation(orientation: Orientation) {
      try {
        await applyOrientation(orientation);
      } catch (error) {
        // Apps that lock their orientation refuse to rotate; the capture records that instead.
        log.debug(`Rotation to ${orientation} was refused: ${errorMessage(error)}`);
        return;
      }
      await settle();
    },
    async orientation(): Promise<Orientation> {
      const value = await client.get(`${base}/orientation`);
      return typeof value === 'string' && value.toUpperCase() === 'LANDSCAPE'
        ? 'landscape'
        : 'portrait';
    },
    async pressTab() {
      if (!android) throw new Error('Keyboard walks are Android only');
      await client.execute('mobile: pressKey', { keycode: KEYCODE_TAB });
    },
    async tap(bounds: Rect) {
      // W3C actions take device pixels on Android and points on iOS.
      const factor = android ? await scale() : 1;
      const x = Math.round((bounds.x + bounds.width / 2) * factor);
      const y = Math.round((bounds.y + bounds.height / 2) * factor);
      await client.post(`${base}/actions`, {
        actions: [
          {
            type: 'pointer',
            id: 'finger1',
            parameters: { pointerType: 'touch' },
            actions: [
              { type: 'pointerMove', duration: 0, origin: 'viewport', x, y },
              { type: 'pointerDown', button: 0 },
              { type: 'pause', duration: 50 },
              { type: 'pointerUp', button: 0 },
            ],
          },
        ],
      });
      await settle();
    },
    async back() {
      if (!android) return;
      await client.post(`${base}/back`);
      await settle();
    },
    async accessibilityAudit(): Promise<PlatformAuditIssue[]> {
      if (android || auditUnsupported) return [];
      try {
        return platformAuditIssues(await client.execute('mobile: performAccessibilityAudit', {}));
      } catch (error) {
        if (!isUnsupportedCommandError(error)) throw error;
        auditUnsupported = true;
        log.warn(
          `The iOS accessibility audit is not available here (it needs Xcode 15 or later): ${errorMessage(error)}`,
        );
        return [];
      }
    },
    /**
     * Experimental: turns TalkBack on, swipes to the next element `maxStops` times and reads what
     * TalkBack logged. TalkBack's log output is not a stable API. Always turns TalkBack off again.
     */
    async readWithScreenReader(maxStops: number): Promise<string[]> {
      if (!android || !(maxStops > 0)) return [];
      // `adb shell input` works in device pixels: use the raw window rect.
      const swipe = swipeRightArgs(rectSize(await client.get(`${base}/window/rect`)));
      try {
        await adb([
          'shell',
          'settings',
          'put',
          'secure',
          'enabled_accessibility_services',
          TALKBACK_SERVICE,
        ]);
        await adb(['shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1']);
        await sleep(TALKBACK_START_MS);
        await adb(['logcat', '-c']);
        for (let i = 0; i < maxStops; i++) {
          await adb(swipe);
          await sleep(TALKBACK_PAUSE_MS);
        }
        const { stdout } = await adb(['logcat', '-d', '-s', 'TalkBack:V']);
        return parseTalkBackSpeech(stdout);
      } finally {
        // `adb shell` joins its arguments into one command line, so an empty value needs quotes.
        const restore = [
          ['shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', '""'],
          ['shell', 'settings', 'put', 'secure', 'accessibility_enabled', '0'],
        ];
        for (const args of restore) {
          try {
            await adb(args);
          } catch (error) {
            log.warn(`Could not turn TalkBack off again: ${errorMessage(error)}`);
          }
        }
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await applyFontScale(1);
      } catch (error) {
        log.debug(`Could not restore the default text size: ${errorMessage(error)}`);
      }
      try {
        await applyOrientation('portrait');
        if (android && autoRotate === '1') {
          await adb(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1']);
        }
      } catch (error) {
        log.debug(`Could not restore portrait orientation: ${errorMessage(error)}`);
      }
      try {
        await client.delete(base);
      } catch (error) {
        // close() usually runs in a `finally`: never hide the scan's own error behind this one.
        log.warn(`Could not end the Appium session: ${errorMessage(error)}`);
      }
    },
  };
}
