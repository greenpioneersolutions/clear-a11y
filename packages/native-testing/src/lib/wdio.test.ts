import { Buffer } from 'node:buffer';
import { createFinding, summarize, type Finding, type ScanResult } from '@clear-a11y/core';
import { parseAndroidSource, parseIosSource, type NativeNode } from '@clear-a11y/device';
import { scanCaptures } from '@clear-a11y/runner';
import type { NativeA11y } from './scanner.js';
import {
  appFromCapabilities,
  ClearA11yService,
  platformOf,
  scaleFromDeviceInfo,
  type WdioBrowserLike,
} from './wdio.js';

vi.mock('@clear-a11y/runner', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  scanCaptures: vi.fn(),
}));
vi.mock('@clear-a11y/device', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  parseAndroidSource: vi.fn(),
  parseIosSource: vi.fn(),
}));

const APP = 'org.cleara11y.fixture';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const root: NativeNode = {
  path: '0',
  type: 'hierarchy',
  role: 'none',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 411, height: 914 },
  accessible: false,
  actionable: false,
  focusable: false,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children: [],
};

const violation: Finding = createFinding({
  ruleId: 'native/missing-label',
  wcag: ['4.1.2'],
  tier: 'violation',
  confidence: 1,
  engine: 'engine-native',
  page: { url: `app://${APP}/cart`, state: 'default', viewport: 'Pixel 8 (Android 15)' },
  target: { selector: 'id=cart_button' },
  message: 'The button has no accessibility label.',
});

const resultOf = (findings: Finding[]): ScanResult => ({
  schemaVersion: 1,
  tool: { name: 'clear-a11y', version: '0.0.0' },
  startedAt: 's',
  finishedAt: 'e',
  targets: [APP],
  pages: [],
  findings,
  errors: [],
  summary: summarize(findings),
});

type ScanCommand = (screen: string) => Promise<Finding[]>;

/** A fake WebdriverIO browser that records the commands the service adds and the scripts it runs. */
function fakeBrowser(over: Partial<WdioBrowserLike> = {}) {
  const commands = new Map<string, (...args: never[]) => unknown>();
  const executed: string[] = [];
  const browser: WdioBrowserLike = {
    capabilities: {},
    getPageSource: async () => '<hierarchy/>',
    takeScreenshot: async () => Buffer.from(PNG).toString('base64'),
    execute: async (script: string) => {
      executed.push(script);
      if (script === 'mobile: deviceInfo') return { displayDensity: 420, model: 'Pixel 8' };
      if (script === 'mobile: deviceScreenInfo') return { scale: 3, statusBarSize: {} };
      throw new Error(`unexpected script ${script}`);
    },
    addCommand: (name, fn) => {
      commands.set(name, fn);
    },
    ...over,
  };
  const a11yScan = (screen: string): Promise<Finding[]> => {
    const command = commands.get('a11yScan');
    if (!command) throw new Error('a11yScan was not registered');
    return (command as ScanCommand)(screen);
  };
  return { browser, commands, executed, a11yScan };
}

const androidCaps = {
  platformName: 'Android',
  'appium:appPackage': APP,
  'appium:deviceName': 'Pixel 8',
  'appium:platformVersion': '15',
};
const iosCaps = {
  platformName: 'iOS',
  'appium:bundleId': APP,
  'appium:deviceName': 'iPhone 16',
  'appium:platformVersion': '18.2',
};

const scanMock = vi.mocked(scanCaptures);
const androidMock = vi.mocked(parseAndroidSource);
const iosMock = vi.mocked(parseIosSource);

beforeEach(() => {
  scanMock.mockReset();
  androidMock.mockReset();
  iosMock.mockReset();
  androidMock.mockReturnValue(root);
  iosMock.mockReturnValue(root);
  scanMock.mockResolvedValue(resultOf([violation]));
});

const a11yOf = (service: ClearA11yService): NativeA11y => {
  if (!service.a11y) throw new Error('before() did not create the scanner');
  return service.a11y;
};

describe('platformOf', () => {
  it('reads platformName case-insensitively', () => {
    expect(platformOf('Android')).toBe('android');
    expect(platformOf(' IOS ')).toBe('ios');
    expect(platformOf('Windows')).toBeUndefined();
    expect(platformOf(undefined)).toBeUndefined();
    expect(platformOf(42)).toBeUndefined();
  });
});

describe('appFromCapabilities', () => {
  it('reads the Android package, device and OS version', () => {
    expect(appFromCapabilities([androidCaps])).toEqual({
      platform: 'android',
      appId: APP,
      device: 'Pixel 8 (Android 15)',
    });
  });

  it('reads the iOS bundle id', () => {
    expect(appFromCapabilities([iosCaps])).toEqual({
      platform: 'ios',
      appId: APP,
      device: 'iPhone 16 (iOS 18.2)',
    });
  });

  it('uses the id that matches the platform when both are set', () => {
    const both = { 'appium:appPackage': 'com.android.app', 'appium:bundleId': 'com.ios.app' };
    expect(appFromCapabilities([{ ...both, platformName: 'Android' }]).appId).toBe(
      'com.android.app',
    );
    expect(appFromCapabilities([{ ...both, platformName: 'iOS' }]).appId).toBe('com.ios.app');
  });

  it('reads unprefixed names (session capabilities) and the appium:options object', () => {
    expect(appFromCapabilities([{ platformName: 'Android', appPackage: APP }]).appId).toBe(APP);
    expect(
      appFromCapabilities([{ platformName: 'iOS', 'appium:options': { bundleId: APP } }]).appId,
    ).toBe(APP);
  });

  it('falls back to later capability objects, then to the config', () => {
    expect(
      appFromCapabilities([{ platformName: 'Android' }, { appPackage: 'com.from.session' }]),
    ).toMatchObject({ platform: 'android', appId: 'com.from.session' });
    expect(
      appFromCapabilities([{ platformName: 'Android' }], { appId: 'com.from.config' }),
    ).toMatchObject({ platform: 'android', appId: 'com.from.config' });
    expect(appFromCapabilities([{}], { platform: 'ios', appId: APP })).toEqual({
      platform: 'ios',
      appId: APP,
    });
  });

  it('tells the platform from the app build when platformName is missing', () => {
    expect(appFromCapabilities([{ 'appium:app': '/builds/fixture.apk' }]).platform).toBe('android');
    expect(appFromCapabilities([{ 'appium:app': '/builds/Fixture.app' }]).platform).toBe('ios');
  });

  it('returns nothing it cannot read', () => {
    expect(appFromCapabilities([undefined, null, 'caps', []])).toEqual({});
    expect(appFromCapabilities([{ platformName: 'Android', 'appium:appPackage': '  ' }])).toEqual({
      platform: 'android',
    });
  });

  it('labels the device without a version when none is given', () => {
    expect(
      appFromCapabilities([{ platformName: 'Android', 'appium:deviceName': 'emulator-5554' }])
        .device,
    ).toBe('emulator-5554');
  });
});

describe('scaleFromDeviceInfo', () => {
  it('divides the Android display density by 160', () => {
    expect(scaleFromDeviceInfo('android', { displayDensity: 420 })).toBe(2.625);
    expect(scaleFromDeviceInfo('android', { displayDensity: '480' })).toBe(3);
  });

  it('reads the iOS screen scale', () => {
    expect(scaleFromDeviceInfo('ios', { scale: 3 })).toBe(3);
  });

  it('returns undefined for missing or unusable values', () => {
    expect(scaleFromDeviceInfo('android', {})).toBeUndefined();
    expect(scaleFromDeviceInfo('android', { displayDensity: 0 })).toBeUndefined();
    expect(scaleFromDeviceInfo('ios', { scale: 'big' })).toBeUndefined();
    expect(scaleFromDeviceInfo('ios', null)).toBeUndefined();
    expect(scaleFromDeviceInfo('ios', { displayDensity: 420 })).toBeUndefined();
  });
});

describe('ClearA11yService', () => {
  it('registers browser.a11yScan in before()', async () => {
    const { browser, commands } = fakeBrowser();
    const service = new ClearA11yService();
    expect(service.a11y).toBeUndefined();
    await service.before(androidCaps, [], browser);
    expect([...commands.keys()]).toEqual(['a11yScan']);
    expect(service.a11y).toBeDefined();
  });

  it('scans an Android screen with its page source, screenshot and density scale', async () => {
    const { browser, executed, a11yScan } = fakeBrowser({
      getPageSource: async () => '<hierarchy rotation="0"/>',
    });
    const service = new ClearA11yService();
    await service.before(androidCaps, [], browser);

    const findings = await a11yScan('cart');

    expect(findings).toEqual([violation]);
    expect(executed).toEqual(['mobile: deviceInfo']);
    expect(androidMock).toHaveBeenCalledWith('<hierarchy rotation="0"/>', { scale: 2.625 });
    const capture = scanMock.mock.calls[0]?.[0][0];
    expect(capture).toMatchObject({
      platform: 'android',
      appId: APP,
      screen: 'cart',
      url: `app://${APP}/cart`,
      device: 'Pixel 8 (Android 15)',
    });
    expect(capture?.default.scale).toBe(2.625);
    expect(capture?.default.screenshot).toEqual(PNG);
    expect(capture?.default.screenshot).toBeInstanceOf(Uint8Array);
  });

  it('scans an iOS screen with the screen scale', async () => {
    const { browser, executed, a11yScan } = fakeBrowser();
    const service = new ClearA11yService();
    await service.before(iosCaps, [], browser);
    await a11yScan('settings');
    expect(executed).toEqual(['mobile: deviceScreenInfo']);
    expect(iosMock).toHaveBeenCalledWith('<hierarchy/>');
    expect(scanMock.mock.calls[0]?.[0][0]?.default.scale).toBe(3);
  });

  it('asks the device for its scale once per session', async () => {
    const { browser, executed, a11yScan } = fakeBrowser();
    const service = new ClearA11yService();
    await service.before(androidCaps, [], browser);
    await a11yScan('one');
    await a11yScan('two');
    expect(executed).toEqual(['mobile: deviceInfo']);
    expect(androidMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to scale 1 and no screenshot when the device cannot give them', async () => {
    const { browser, a11yScan } = fakeBrowser({
      execute: async () => {
        throw new Error('unknown command');
      },
      takeScreenshot: async () => {
        throw new Error('secure window');
      },
    });
    const service = new ClearA11yService();
    await service.before(androidCaps, [], browser);
    await a11yScan('cart');
    const capture = scanMock.mock.calls[0]?.[0][0];
    expect(capture?.default.scale).toBe(1);
    expect(capture?.default.screenshot).toBeUndefined();
  });

  it('reads the app from the session capabilities and the config when the requested ones lack it', async () => {
    const fromSession = fakeBrowser({ capabilities: { appPackage: 'com.from.session' } });
    const a = new ClearA11yService();
    await a.before({ platformName: 'Android' }, [], fromSession.browser);
    await fromSession.a11yScan('home');
    expect(scanMock.mock.calls[0]?.[0][0]?.appId).toBe('com.from.session');

    const fromConfig = fakeBrowser();
    const b = new ClearA11yService({ config: { native: { appId: 'com.from.config' } } });
    await b.before({ platformName: 'iOS' }, [], fromConfig.browser);
    await fromConfig.a11yScan('home');
    expect(scanMock.mock.calls[1]?.[0][0]).toMatchObject({
      appId: 'com.from.config',
      platform: 'ios',
      device: 'device',
    });
  });

  it('fails the scan with a clear message when it cannot tell the platform or the app', async () => {
    const noPlatform = fakeBrowser();
    await new ClearA11yService().before({ 'appium:appPackage': APP }, [], noPlatform.browser);
    await expect(noPlatform.a11yScan('home')).rejects.toThrow(/platformName/);

    const noApp = fakeBrowser();
    await new ClearA11yService().before({ platformName: 'Android' }, [], noApp.browser);
    await expect(noApp.a11yScan('home')).rejects.toThrow(/appium:appPackage/);
    expect(scanMock).not.toHaveBeenCalled();
  });

  it('requires a screen name', async () => {
    const { browser, a11yScan } = fakeBrowser();
    await new ClearA11yService().before(androidCaps, [], browser);
    await expect(a11yScan('  ')).rejects.toThrow(/screen name/);
    expect(scanMock).not.toHaveBeenCalled();
  });

  it('writes the merged report once in after()', async () => {
    const { browser, a11yScan } = fakeBrowser();
    const service = new ClearA11yService({ outDir: 'unused' });
    await service.before(androidCaps, [], browser);
    const write = vi
      .spyOn(a11yOf(service), 'writeReports')
      .mockResolvedValue(['unused/report.json']);
    await a11yScan('cart');
    await a11yScan('checkout');

    await service.after();
    await service.after();

    expect(write).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when no screen was scanned', async () => {
    const { browser } = fakeBrowser();
    const service = new ClearA11yService();
    await service.before(androidCaps, [], browser);
    const write = vi.spyOn(a11yOf(service), 'writeReports').mockResolvedValue([]);
    await service.after();
    expect(write).not.toHaveBeenCalled();
  });

  it('does nothing in after() when before() never ran', async () => {
    await expect(new ClearA11yService().after()).resolves.toBeUndefined();
  });
});
