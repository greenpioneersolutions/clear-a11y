import { Buffer } from 'node:buffer';
import type { Finding } from '@clear-a11y/core';
import { platformFromApp, type Platform } from '@clear-a11y/device';
import { createNativeA11y, type NativeA11y, type NativeA11yOptions } from './scanner.js';

/** The small part of a WebdriverIO browser the service uses (no webdriverio dependency). */
export interface WdioBrowserLike {
  capabilities: Record<string, unknown>;
  getPageSource(): Promise<string>;
  takeScreenshot(): Promise<string>;
  execute(script: string, ...args: unknown[]): Promise<unknown>;
  addCommand(name: string, fn: (...args: never[]) => unknown): void;
}

/** What the service reads about the app under test from the session's capabilities. */
export interface SessionApp {
  platform?: Platform;
  /** Android package name or iOS bundle id. */
  appId?: string;
  /** Device label for the report, e.g. "Pixel 8 (Android 15)". */
  device?: string;
}

type Capabilities = Record<string, unknown>;

const isRecord = (value: unknown): value is Capabilities =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A trimmed non-empty string, else undefined. */
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** A capability by its W3C `appium:` name, its bare name (session capabilities) or inside `appium:options`. */
function capability(caps: Capabilities, name: string): string | undefined {
  const nested = caps['appium:options'];
  return (
    text(caps[`appium:${name}`]) ??
    text(caps[name]) ??
    (isRecord(nested) ? text(nested[name]) : undefined)
  );
}

/** `platformName` ("Android", "iOS", any case) as a Platform. */
export function platformOf(value: unknown): Platform | undefined {
  const name = text(value)?.toLowerCase();
  return name === 'android' ? 'android' : name === 'ios' ? 'ios' : undefined;
}

const OS_NAME: Record<Platform, string> = { android: 'Android', ios: 'iOS' };

/**
 * The platform, app id and device label of a session, from the first capability object that has
 * each one (pass the requested capabilities first, then `browser.capabilities`), falling back to
 * `fallback` (the config's `native.platform` and `native.appId`). Never throws.
 */
export function appFromCapabilities(
  sources: readonly unknown[],
  fallback: { platform?: Platform; appId?: string } = {},
): SessionApp {
  const records = sources.filter(isRecord);
  const first = <T>(read: (caps: Capabilities) => T | undefined): T | undefined => {
    for (const caps of records) {
      const value = read(caps);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const platform =
    first((c) => platformOf(c['platformName'])) ??
    fallback.platform ??
    first((c) => platformFromApp(capability(c, 'app')));
  const appPackage = first((c) => capability(c, 'appPackage'));
  const bundleId = first((c) => capability(c, 'bundleId'));
  const appId =
    (platform === 'ios'
      ? bundleId
      : platform === 'android'
        ? appPackage
        : (appPackage ?? bundleId)) ?? text(fallback.appId);
  const deviceName = first((c) => capability(c, 'deviceName'));
  const version = first((c) => capability(c, 'platformVersion'));
  const os = platform ? `${OS_NAME[platform]} ${version ?? ''}`.trim() : version;
  const device = deviceName && version ? `${deviceName} (${os ?? version})` : deviceName;
  return {
    ...(platform ? { platform } : {}),
    ...(appId ? { appId } : {}),
    ...(device ? { device } : {}),
  };
}

/**
 * Screenshot pixels per point from Appium's device info: Android `mobile: deviceInfo`
 * `displayDensity` / 160; iOS `mobile: deviceScreenInfo` `scale`. Undefined when unusable.
 */
export function scaleFromDeviceInfo(platform: Platform, info: unknown): number | undefined {
  if (!isRecord(info)) return undefined;
  const raw = platform === 'android' ? Number(info['displayDensity']) / 160 : Number(info['scale']);
  return Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

const DEVICE_INFO_SCRIPT: Record<Platform, string> = {
  android: 'mobile: deviceInfo',
  ios: 'mobile: deviceScreenInfo',
};

/** The device's scale, or 1 when Appium can't tell (bounds are then read as given). */
async function deviceScale(browser: WdioBrowserLike, platform: Platform): Promise<number> {
  try {
    return scaleFromDeviceInfo(platform, await browser.execute(DEVICE_INFO_SCRIPT[platform])) ?? 1;
  } catch {
    return 1;
  }
}

/** The PNG screenshot, or undefined when the device refuses (contrast checks are then skipped). */
async function screenshotBytes(browser: WdioBrowserLike): Promise<Uint8Array | undefined> {
  try {
    const base64 = await browser.takeScreenshot();
    return base64 ? new Uint8Array(Buffer.from(base64, 'base64')) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * WebdriverIO service: adds `browser.a11yScan(screen)` and writes the merged report after the
 * run. Register it in wdio.conf: `services: [[ClearA11yService, options]]`.
 */
export class ClearA11yService {
  /** The scanner behind `browser.a11yScan`, created when the session starts (`before`). */
  a11y: NativeA11y | undefined;
  private scanned = 0;
  private written = false;

  constructor(readonly options: NativeA11yOptions = {}) {}

  /**
   * WebdriverIO `before` hook: reads the platform and app from the capabilities and adds the
   * `a11yScan(screen)` command, which scans the screen the test is on and returns its findings.
   * The command fails when the platform or app id can't be found, so sessions that never scan
   * are not affected.
   */
  async before(capabilities: unknown, _specs: unknown, browser: WdioBrowserLike): Promise<void> {
    const native = this.options.config?.native;
    const app = appFromCapabilities([capabilities, browser.capabilities], {
      ...(native?.platform ? { platform: native.platform } : {}),
      ...(native?.appId ? { appId: native.appId } : {}),
    });
    const a11y = createNativeA11y(this.options);
    this.a11y = a11y;
    let scale: Promise<number> | undefined;

    browser.addCommand('a11yScan', async (screen: string): Promise<Finding[]> => {
      const name = typeof screen === 'string' ? screen.trim() : '';
      if (!name) {
        throw new Error(
          'Clear A11Y: browser.a11yScan(screen) needs a screen name for the report, e.g. browser.a11yScan("checkout").',
        );
      }
      const { platform, appId, device } = app;
      if (!platform) {
        throw new Error(
          'Clear A11Y: cannot tell the platform of this session. Set the platformName capability ("Android" or "iOS") or native.platform in the config.',
        );
      }
      if (!appId) {
        throw new Error(
          'Clear A11Y: cannot tell which app this session tests. Set the appium:appPackage (Android) or appium:bundleId (iOS) capability, or native.appId in the config.',
        );
      }
      scale ??= deviceScale(browser, platform);
      const pixelsPerPoint = await scale;
      const source = await browser.getPageSource();
      const screenshot = await screenshotBytes(browser);
      const findings = await a11y.scanScreen({
        platform,
        appId,
        screen: name,
        source,
        scale: pixelsPerPoint,
        ...(screenshot ? { screenshot } : {}),
        ...(device ? { device } : {}),
      });
      this.scanned++;
      return findings;
    });
  }

  /** WebdriverIO `after` hook: writes the merged report once, if any screen was scanned. */
  async after(): Promise<void> {
    if (this.written || !this.a11y || this.scanned === 0) return;
    this.written = true;
    await this.a11y.writeReports();
  }
}
