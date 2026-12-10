import { join } from 'node:path';
import {
  createFinding,
  resolveConfig,
  type ClearA11yConfigInput,
  type Finding,
  type FindingInput,
  type SourceLocation,
} from '@clear-a11y/core';
import type {
  CaptureOptions,
  DeviceSession,
  NativeEngine,
  NativeNode,
  Platform,
  ScreenCapture,
  ScreenContext,
  SessionOptions,
} from '@clear-a11y/device';
import { captureOptionsFor, scanApp, scanCaptures } from './scan-app.js';

// Device I/O, the engines, speech confirmation and source mapping are faked: these tests cover
// how the runner wires them together, not the checks themselves.
const mocks = vi.hoisted(() => ({
  appiumStatus: vi.fn(),
  captureScreen: vi.fn(),
  saveCapture: vi.fn(),
  parse: vi.fn((xml: string) => JSON.parse(xml) as unknown),
  confirm: vi.fn(),
  mapTestIds: vi.fn(),
  mapSource: vi.fn(),
  engines: { list: [] as NativeEngine[] },
}));
vi.mock('./engines.js', () => ({ nativeEngines: () => mocks.engines.list }));
vi.mock('@clear-a11y/device', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  appiumStatus: mocks.appiumStatus,
  captureScreen: mocks.captureScreen,
  saveCapture: mocks.saveCapture,
  parseAndroidSource: mocks.parse,
  parseIosSource: mocks.parse,
}));
vi.mock('@clear-a11y/engine-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  confirmNativeFindings: mocks.confirm,
}));
vi.mock('@clear-a11y/repo', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  mapTestIds: mocks.mapTestIds,
  mapNativeFindingsToSource: mocks.mapSource,
}));

const node = (over: Partial<NativeNode> = {}, children: NativeNode[] = []): NativeNode => ({
  path: '0',
  type: 'android.widget.FrameLayout',
  role: 'none',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 400, height: 800 },
  accessible: false,
  actionable: false,
  focusable: false,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children,
  ...over,
});

const emptyScreen = node();

const captureOf = (
  screen: string,
  platform: Platform = 'android',
  root: NativeNode = emptyScreen,
  over: Partial<ScreenCapture> = {},
): ScreenCapture => ({
  platform,
  appId: 'org.example',
  screen,
  url: `app://org.example/${encodeURIComponent(screen)}`,
  device: 'Pixel 8',
  default: {
    platform,
    root,
    screen: { width: 400, height: 800 },
    scale: 2,
    orientation: 'portrait',
    fontScale: 1,
  },
  fontScaled: [],
  ...over,
});

const findingOn = (ctx: ScreenContext, over: Partial<FindingInput> = {}): Finding =>
  createFinding({
    ruleId: 'native/missing-label',
    wcag: ['4.1.2'],
    tier: 'violation',
    confidence: 0.9,
    engine: 'engine-native',
    page: { url: ctx.capture.url, state: ctx.state, viewport: ctx.capture.device },
    target: { selector: 'id=cart_button', role: 'button' },
    message: 'The cart button has no accessibility label.',
    ...over,
  });

const engine = (
  name: string,
  run: (ctx: ScreenContext) => Finding[] | Promise<Finding[]>,
): NativeEngine => ({ name, run: async (ctx) => run(ctx) });

/** The default fake engine: one missing-label finding on every capture. */
const oneFinding = (): NativeEngine => engine('engine-native', (ctx) => [findingOn(ctx)]);

const configFor = (
  native: NonNullable<ClearA11yConfigInput['native']> = {},
  extra: ClearA11yConfigInput = {},
) => resolveConfig({ ...extra, native: { appId: 'org.example', platform: 'android', ...native } });

/**
 * A fake Appium session. Opening a screen shows `home`; a tap shows `afterTap`; back returns
 * to `home`. Calls are logged so tests can check the order and that the session was closed.
 */
function fakeDevice(
  platform: Platform = 'android',
  trees: { home?: NativeNode; afterTap?: NativeNode } = {},
  over: Partial<DeviceSession> = {},
) {
  const calls: string[] = [];
  const opened: SessionOptions[] = [];
  const home = trees.home ?? emptyScreen;
  let current = home;
  const session: DeviceSession = {
    platform,
    appId: 'org.example',
    device: 'Pixel 8',
    scale: async () => 2,
    windowSize: async () => ({ width: 400, height: 800 }),
    source: async () => JSON.stringify(current),
    screenshot: async () => new Uint8Array(),
    openDeepLink: async (url) => {
      calls.push(`open ${url}`);
      current = home;
    },
    relaunch: async () => {
      calls.push('relaunch');
      current = home;
    },
    setFontScale: async () => undefined,
    setOrientation: async () => undefined,
    orientation: async () => 'portrait',
    pressTab: async () => undefined,
    tap: async () => {
      calls.push('tap');
      current = trees.afterTap ?? current;
    },
    back: async () => {
      calls.push('back');
      current = home;
    },
    accessibilityAudit: async () => [],
    readWithScreenReader: async () => [],
    close: async () => {
      calls.push('close');
    },
    ...over,
  };
  // The fake capture shows whatever the session currently displays.
  mocks.captureScreen.mockImplementation(async (s: DeviceSession, screen: { name: string }) =>
    captureOf(screen.name, s.platform, current),
  );
  const openSession = async (options: SessionOptions): Promise<DeviceSession> => {
    opened.push(options);
    return session;
  };
  return { session, calls, opened, openSession };
}

beforeEach(() => {
  mocks.appiumStatus.mockReset().mockResolvedValue({ ok: true, version: '2.11.0' });
  mocks.captureScreen
    .mockReset()
    .mockImplementation(async (s: DeviceSession, screen: { name: string }) =>
      captureOf(screen.name, s.platform),
    );
  mocks.saveCapture.mockReset().mockResolvedValue(undefined);
  mocks.parse.mockClear();
  mocks.confirm
    .mockReset()
    .mockImplementation((findings: Finding[]) => findings.map((f) => ({ ...f, confidence: 0.99 })));
  mocks.mapTestIds.mockReset().mockResolvedValue(new Map());
  mocks.mapSource
    .mockReset()
    .mockImplementation((findings: Finding[], ids: ReadonlyMap<string, SourceLocation>) =>
      findings.map((f) => {
        const source = ids.get(f.target.selector.replace(/^id=/, ''));
        return source ? { ...f, source } : f;
      }),
    );
  mocks.engines.list = [oneFinding()];
});

describe('captureOptionsFor', () => {
  it('walks with the keyboard and reads with TalkBack on Android only', () => {
    const native = configFor({ keyboard: true, screenReader: true, audit: true }).native;
    expect(captureOptionsFor(native, 'android')).toEqual<CaptureOptions>({
      fontScales: [2],
      orientation: true,
      keyboard: true,
      maxTabStops: 60,
      audit: false,
      screenReaderStops: 40,
    });
    expect(captureOptionsFor(native, 'ios')).toEqual<CaptureOptions>({
      fontScales: [2],
      orientation: true,
      keyboard: false,
      maxTabStops: 60,
      audit: true,
      screenReaderStops: 0,
    });
  });

  it('follows the config switches', () => {
    const native = configFor({
      fontScales: [1.5, 3],
      orientation: false,
      keyboard: false,
      maxTabStops: 5,
      audit: false,
      screenReader: false,
    }).native;
    expect(captureOptionsFor(native, 'android')).toEqual<CaptureOptions>({
      fontScales: [1.5, 3],
      orientation: false,
      keyboard: false,
      maxTabStops: 5,
      audit: false,
      screenReaderStops: 0,
    });
    expect(captureOptionsFor(native, 'ios').audit).toBe(false);
  });
});

describe('scanCaptures', () => {
  it('returns a ScanResult: one page per screen, app ids as targets, findings and summary', async () => {
    const result = await scanCaptures([captureOf('home'), captureOf('settings')], {
      config: resolveConfig({}),
      startedAt: '2026-12-06T10:00:00.000Z',
    });

    expect(result.schemaVersion).toBe(1);
    expect(result.tool.name).toBe('clear-a11y');
    expect(result.startedAt).toBe('2026-12-06T10:00:00.000Z');
    expect(result.targets).toEqual(['org.example']);
    expect(result.pages).toEqual([
      { url: 'app://org.example/home', viewport: 'Pixel 8', states: ['default'] },
      { url: 'app://org.example/settings', viewport: 'Pixel 8', states: ['default'] },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.findings.map((f) => [f.page.url, f.page.state, f.page.viewport])).toEqual([
      ['app://org.example/home', 'default', 'Pixel 8'],
      ['app://org.example/settings', 'default', 'Pixel 8'],
    ]);
    expect(result.summary).toMatchObject({
      total: 2,
      byTier: { violation: 2, likely: 0, 'needs-review': 0 },
      byEngine: { 'engine-native': 2 },
      bySc: { '4.1.2': 2 },
    });
    expect(result.checked).toBeUndefined();
  });

  it('gives the engines the capture, the default state, the config and an artifact sink', async () => {
    const seen: ScreenContext[] = [];
    mocks.engines.list = [
      engine('engine-native', (ctx) => {
        seen.push(ctx);
        return [];
      }),
    ];
    const config = resolveConfig({});
    const capture = captureOf('home');

    await scanCaptures([capture], { config });

    expect(seen).toHaveLength(1);
    expect(seen[0]?.capture).toBe(capture);
    expect(seen[0]?.state).toBe('default');
    expect(seen[0]?.config).toBe(config);
    await expect(seen[0]?.artifacts.save('crop', new Uint8Array([1]))).resolves.toBe('');
  });

  it('lists each app once in the targets, or uses the targets given', async () => {
    const captures = [
      captureOf('home'),
      captureOf('cart'),
      captureOf('home', 'ios', emptyScreen, { appId: 'org.other', url: 'app://org.other/home' }),
    ];
    const auto = await scanCaptures(captures, { config: resolveConfig({}) });
    expect(auto.targets).toEqual(['org.example', 'org.other']);

    const given = await scanCaptures(captures, {
      config: resolveConfig({}),
      targets: ['fixtures/native/recorded'],
    });
    expect(given.targets).toEqual(['fixtures/native/recorded']);
  });

  it('keeps one finding per stable id and sorts by tier', async () => {
    mocks.engines.list = [
      engine('engine-native', (ctx) => [
        findingOn(ctx, { tier: 'likely', ruleId: 'native/target-size', wcag: ['2.5.8'] }),
        findingOn(ctx),
        findingOn(ctx, { confidence: 0.95 }),
      ]),
    ];

    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });

    expect(result.findings.map((f) => [f.ruleId, f.confidence])).toEqual([
      ['native/missing-label', 0.95],
      ['native/target-size', 0.9],
    ]);
  });

  it('records a failing engine as an error on the device viewport and keeps the other findings', async () => {
    mocks.engines.list = [
      engine('ai-native-label-quality', () => {
        throw new Error('model unavailable');
      }),
      oneFinding(),
    ];

    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });

    expect(result.errors).toEqual([
      {
        url: 'app://org.example/home',
        state: 'default',
        viewport: 'Pixel 8',
        engine: 'ai-native-label-quality',
        message: 'model unavailable',
      },
    ]);
    expect(result.findings).toHaveLength(1);
    expect(result.pages[0]?.states).toEqual(['default']);
  });

  it('confirms findings with screen reader speech only on captures that have it', async () => {
    const spoken = ['Cart, button', 'Unlabeled, button'];

    const result = await scanCaptures(
      [captureOf('home', 'android', emptyScreen, { spoken }), captureOf('settings')],
      { config: resolveConfig({}) },
    );

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    const [findings, speech] = mocks.confirm.mock.calls[0] as [Finding[], string[]];
    expect(findings.map((f) => f.page.url)).toEqual(['app://org.example/home']);
    expect(speech).toEqual(spoken);
    const confidence = Object.fromEntries(result.findings.map((f) => [f.page.url, f.confidence]));
    expect(confidence).toEqual({
      'app://org.example/home': 0.99,
      'app://org.example/settings': 0.9,
    });
  });

  it('confirms even when the screen reader said nothing (an empty transcript is still evidence)', async () => {
    await scanCaptures([captureOf('home', 'android', emptyScreen, { spoken: [] })], {
      config: resolveConfig({}),
    });
    expect(mocks.confirm).toHaveBeenCalledWith(expect.any(Array), []);
  });

  it('maps findings to source, reading testIDs once, when native.sourceRoot is set', async () => {
    const location: SourceLocation = { file: 'src/Cart.tsx', line: 12 };
    mocks.mapTestIds.mockResolvedValue(new Map([['cart_button', location]]));

    const result = await scanCaptures([captureOf('home'), captureOf('cart')], {
      config: resolveConfig({ native: { sourceRoot: 'app/src' } }),
    });

    expect(mocks.mapTestIds).toHaveBeenCalledTimes(1);
    expect(mocks.mapTestIds).toHaveBeenCalledWith('app/src');
    expect(mocks.mapSource).toHaveBeenCalledTimes(2);
    expect(result.findings.map((f) => f.source)).toEqual([location, location]);
  });

  it('does not map to source without native.sourceRoot', async () => {
    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });
    expect(mocks.mapTestIds).not.toHaveBeenCalled();
    expect(mocks.mapSource).not.toHaveBeenCalled();
    expect(result.findings[0]?.source).toBeUndefined();
  });

  it('records an error and still reports findings when the source folder cannot be read', async () => {
    mocks.mapTestIds.mockRejectedValue(new Error('ENOENT: no such file or directory'));

    const result = await scanCaptures([captureOf('home'), captureOf('cart')], {
      config: resolveConfig({ native: { sourceRoot: 'missing/src' } }),
    });

    expect(result.findings).toHaveLength(2);
    expect(result.errors).toEqual([
      {
        url: 'missing/src',
        state: 'default',
        viewport: 'none',
        engine: 'source-map',
        message: 'could not map testIDs to source: ENOENT: no such file or directory',
      },
    ]);
    expect(mocks.mapTestIds).toHaveBeenCalledTimes(1);
  });

  it('resolves a needs-review finding with a pass from another deterministic engine', async () => {
    mocks.engines.list = [
      engine('engine-native', (ctx) => {
        ctx.recordPass?.({ ruleId: 'native/measured', wcag: ['2.4.6'], selector: 'id=more_1' });
        return [];
      }),
      engine('engine-review', (ctx) => [
        findingOn(ctx, {
          engine: 'engine-review',
          ruleId: 'native/duplicate-label',
          wcag: ['2.4.6'],
          tier: 'needs-review',
          target: { selector: 'id=more_1' },
          question: 'Do the three "More" buttons need different labels?',
        }),
      ]),
    ];

    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });

    expect(result.findings).toEqual([]);
    expect(result.resolved).toHaveLength(1);
    expect(result.resolved?.[0]?.resolvedBy).toMatchObject({
      engine: 'engine-native',
      page: { url: 'app://org.example/home', state: 'default', viewport: 'Pixel 8' },
      selector: 'id=more_1',
    });
    expect(result.summary.resolved).toBe(1);
  });

  it('records reportIncomplete as an incompletePages entry on the screen it ran on (ADR 0026)', async () => {
    mocks.engines.list = [
      engine('engine-native', (ctx) => {
        ctx.reportIncomplete?.('cap', { ruleId: 'native/keyboard-order' });
        // A repeat with a more informative reason replaces the stored one.
        ctx.reportIncomplete?.('time-budget', { ruleId: 'native/keyboard-order' });
        // An empty rule id is an engine-wide entry.
        ctx.reportIncomplete?.('cap', { ruleId: '' });
        return [findingOn(ctx)];
      }),
    ];

    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });

    const view = { url: 'app://org.example/home', state: 'default', viewport: 'Pixel 8' };
    expect(result.incompletePages).toEqual([
      { ...view, engine: 'engine-native', reason: 'cap' },
      { ...view, engine: 'engine-native', reason: 'time-budget', ruleId: 'native/keyboard-order' },
    ]);
    // engine-native is not an opt-in engine: no family is flagged.
    expect(result).not.toHaveProperty('incompleteFamilies');
    expect(result.findings).toHaveLength(1);
    expect(result.errors).toEqual([]);
  });

  it('flags the ai family for an ai-native-label-quality entry (decision 46)', async () => {
    mocks.engines.list = [
      engine('ai-native-label-quality', (ctx) => {
        ctx.reportIncomplete?.('cap', { ruleId: 'ai/native-label-quality' });
        return [];
      }),
      oneFinding(),
    ];

    const result = await scanCaptures([captureOf('home'), captureOf('cart')], {
      config: resolveConfig({}),
    });

    expect(result.incompletePages).toEqual(
      ['cart', 'home'].map((screen) => ({
        url: `app://org.example/${screen}`,
        state: 'default',
        viewport: 'Pixel 8',
        engine: 'ai-native-label-quality',
        reason: 'cap',
        ruleId: 'ai/native-label-quality',
      })),
    );
    expect(result.incompleteFamilies).toEqual(['ai']);
  });

  it('ignores reports from an engine that timed out and kept running', async () => {
    let late: (() => void) | undefined;
    mocks.engines.list = [
      engine(
        'engine-native',
        (ctx) =>
          new Promise<Finding[]>(() => {
            late = () => ctx.reportIncomplete?.('incomplete');
          }),
      ),
    ];

    const result = await scanCaptures([captureOf('home')], {
      config: resolveConfig({ timeoutMs: 1 }),
    });
    late?.();

    expect(result.errors.map((e) => e.engine)).toEqual(['engine-native']);
    expect(result).not.toHaveProperty('incompletePages');
  });

  it('leaves incompletePages out when no engine reports a gap', async () => {
    const result = await scanCaptures([captureOf('home')], { config: resolveConfig({}) });
    expect(result).not.toHaveProperty('incompletePages');
    expect(result).not.toHaveProperty('incompleteFamilies');
  });

  it('is an empty result for no captures', async () => {
    const result = await scanCaptures([], { config: resolveConfig({}) });
    expect(result.pages).toEqual([]);
    expect(result.findings).toEqual([]);
    expect(result.targets).toEqual([]);
    expect(result.summary.total).toBe(0);
  });
});

describe('scanApp', () => {
  it('requires native.appId', async () => {
    const device = fakeDevice();
    await expect(
      scanApp({ config: resolveConfig({}), openSession: device.openSession }),
    ).rejects.toThrow('native.appId is required: the Android package name or iOS bundle id');
    expect(mocks.appiumStatus).not.toHaveBeenCalled();
    expect(device.opened).toEqual([]);
  });

  it('refuses an app whose platform cannot be told', async () => {
    const device = fakeDevice();
    await expect(
      scanApp({
        config: resolveConfig({ native: { appId: 'org.example', app: 'build/app.zip' } }),
        openSession: device.openSession,
      }),
    ).rejects.toThrow(/Cannot tell the platform of build\/app\.zip/);
    await expect(
      scanApp({
        config: resolveConfig({ native: { appId: 'org.example' } }),
        openSession: device.openSession,
      }),
    ).rejects.toThrow(/native\.platform/);
    expect(mocks.appiumStatus).not.toHaveBeenCalled();
    expect(device.opened).toEqual([]);
  });

  it('stops with the Appium reason when Appium does not answer', async () => {
    mocks.appiumStatus.mockResolvedValue({
      ok: false,
      reason: 'Appium is not answering at http://127.0.0.1:4723: start it with `appium`.',
    });
    const device = fakeDevice();
    await expect(scanApp({ config: configFor(), openSession: device.openSession })).rejects.toThrow(
      'Appium is not answering at http://127.0.0.1:4723: start it with `appium`.',
    );
    expect(mocks.appiumStatus).toHaveBeenCalledWith('http://127.0.0.1:4723');
    expect(device.opened).toEqual([]);
  });

  it('opens a session with the platform taken from the app build', async () => {
    const device = fakeDevice();
    await scanApp({
      config: resolveConfig({
        native: { appId: 'org.example', app: 'build/app-debug.apk', device: 'Pixel 8' },
      }),
      openSession: device.openSession,
    });
    expect(device.opened).toHaveLength(1);
    expect(device.opened[0]).toMatchObject({
      appiumUrl: 'http://127.0.0.1:4723',
      platform: 'android',
      appId: 'org.example',
      app: 'build/app-debug.apk',
      device: 'Pixel 8',
      timeoutMs: 120_000,
    });
  });

  it('opens each deep link, captures and scans it, reports progress and closes the session', async () => {
    const device = fakeDevice();
    const progress: [string, number][] = [];

    const result = await scanApp({
      config: configFor({
        screens: ['clearfixture://screen/missing-label', 'clearfixture://screen/contrast'],
      }),
      openSession: device.openSession,
      onScreen: (screen, findings) => progress.push([screen, findings]),
    });

    expect(device.calls).toEqual([
      'open clearfixture://screen/missing-label',
      'open clearfixture://screen/contrast',
      'close',
    ]);
    expect(mocks.captureScreen.mock.calls.map((c) => (c[1] as { name: string }).name)).toEqual([
      'missing-label',
      'contrast',
    ]);
    expect(progress).toEqual([
      ['missing-label', 1],
      ['contrast', 1],
    ]);
    expect(result.targets).toEqual(['org.example']);
    expect(result.pages.map((p) => [p.url, p.states])).toEqual([
      ['app://org.example/missing-label', ['default']],
      ['app://org.example/contrast', ['default']],
    ]);
    expect(result.findings).toHaveLength(2);
    expect(result.errors).toEqual([]);
  });

  it('scans the launch screen after a relaunch when no screens are configured', async () => {
    const device = fakeDevice();
    const result = await scanApp({ config: configFor(), openSession: device.openSession });
    expect(device.calls).toEqual(['relaunch', 'close']);
    expect(result.pages.map((p) => p.url)).toEqual(['app://org.example/launch']);
  });

  it('records a screen that times out as an error and still scans the others', async () => {
    const device = fakeDevice();
    mocks.captureScreen.mockImplementation(async (s: DeviceSession, screen: { name: string }) =>
      screen.name === 'slow'
        ? new Promise<ScreenCapture>(() => undefined)
        : captureOf(screen.name, s.platform),
    );
    const progress: [string, number][] = [];

    const result = await scanApp({
      config: configFor({ screens: ['app://screen/slow', 'app://screen/fast'], timeoutMs: 5 }),
      openSession: device.openSession,
      onScreen: (screen, findings) => progress.push([screen, findings]),
    });

    expect(result.errors).toEqual([
      {
        url: 'app://org.example/slow',
        state: 'default',
        viewport: 'Pixel 8',
        engine: 'device',
        message: 'screen slow timed out after 5ms',
      },
    ]);
    expect(result.pages).toEqual([
      {
        url: 'app://org.example/slow',
        viewport: 'Pixel 8',
        states: [],
        error: 'screen slow timed out after 5ms',
      },
      { url: 'app://org.example/fast', viewport: 'Pixel 8', states: ['default'] },
    ]);
    expect(result.findings.map((f) => f.page.url)).toEqual(['app://org.example/fast']);
    expect(progress).toEqual([
      ['slow', 0],
      ['fast', 1],
    ]);
    expect(device.calls.at(-1)).toBe('close');
  });

  it('records a screen whose deep link fails and moves on', async () => {
    const device = fakeDevice(
      'android',
      {},
      {
        openDeepLink: async (url) => {
          if (url.endsWith('/broken')) throw new Error('activity not found');
        },
      },
    );

    const result = await scanApp({
      config: configFor({ screens: ['app://screen/broken', 'app://screen/ok'] }),
      openSession: device.openSession,
    });

    expect(result.errors.map((e) => [e.url, e.engine, e.message])).toEqual([
      ['app://org.example/broken', 'device', 'activity not found'],
    ]);
    expect(result.findings.map((f) => f.page.url)).toEqual(['app://org.example/ok']);
  });

  it('closes the session when the scan fails', async () => {
    const device = fakeDevice();
    mocks.mapSource.mockImplementation(() => {
      throw new Error('source map exploded');
    });

    await expect(
      scanApp({
        config: configFor({ sourceRoot: 'app/src', screens: ['app://screen/a'] }),
        openSession: device.openSession,
      }),
    ).rejects.toThrow('source map exploded');
    expect(device.calls).toContain('close');
  });

  it('stops between screens when aborted, and closes the session', async () => {
    const device = fakeDevice();
    const controller = new AbortController();

    await expect(
      scanApp({
        config: configFor({ screens: ['app://screen/a', 'app://screen/b'] }),
        openSession: device.openSession,
        signal: controller.signal,
        onScreen: () => controller.abort(),
      }),
    ).rejects.toThrow(/abort/i);
    expect(mocks.captureScreen).toHaveBeenCalledTimes(1);
    expect(device.calls).toEqual(['open app://screen/a', 'close']);
  });

  it('does not open a session when aborted before it starts', async () => {
    const device = fakeDevice();
    const controller = new AbortController();
    controller.abort();
    await expect(
      scanApp({ config: configFor(), openSession: device.openSession, signal: controller.signal }),
    ).rejects.toThrow(/abort/i);
    expect(device.opened).toEqual([]);
  });

  it('still returns the result when closing the session fails', async () => {
    const warnings: string[] = [];
    const noop = (): void => undefined;
    const device = fakeDevice(
      'android',
      {},
      {
        close: async () => {
          throw new Error('session already gone');
        },
      },
    );

    const result = await scanApp({
      config: configFor(),
      openSession: device.openSession,
      log: { debug: noop, info: noop, warn: (m) => warnings.push(m), error: noop },
    });

    expect(result.findings).toHaveLength(1);
    expect(warnings).toContain('could not close the device session');
  });

  it('writes default captures to <recordDir>/<platform>/<screen>', async () => {
    const device = fakeDevice('ios');

    await scanApp({
      config: configFor({
        platform: 'ios',
        screens: ['clearfixture://screen/missing-label', 'clearfixture://screen/contrast'],
      }),
      openSession: device.openSession,
      recordDir: 'recordings',
    });

    expect(mocks.saveCapture.mock.calls.map((c) => c[0])).toEqual([
      join('recordings', 'ios', 'missing-label'),
      join('recordings', 'ios', 'contrast'),
    ]);
    expect((mocks.saveCapture.mock.calls[0]?.[1] as ScreenCapture).screen).toBe('missing-label');
  });

  it('does not record without recordDir', async () => {
    const device = fakeDevice();
    await scanApp({ config: configFor(), openSession: device.openSession });
    expect(mocks.saveCapture).not.toHaveBeenCalled();
  });

  it('records a failed recording as an error but still scans the screen', async () => {
    const device = fakeDevice();
    mocks.saveCapture.mockRejectedValue(new Error('EACCES: permission denied'));

    const result = await scanApp({
      config: configFor({ screens: ['app://screen/home'] }),
      openSession: device.openSession,
      recordDir: '/read-only',
    });

    expect(result.findings).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ url: 'app://org.example/home', engine: 'record' });
    expect(result.errors[0]?.message).toContain('EACCES: permission denied');
  });

  it('captures with the keyboard walk off on iOS', async () => {
    const device = fakeDevice('ios');

    await scanApp({
      config: configFor({ platform: 'ios', keyboard: true, screenReader: true }),
      openSession: device.openSession,
    });

    const options = mocks.captureScreen.mock.calls[0]?.[2] as CaptureOptions;
    expect(options).toMatchObject({ keyboard: false, audit: true, screenReaderStops: 0 });
  });

  it('captures with the keyboard walk on Android when configured', async () => {
    const device = fakeDevice('android');

    await scanApp({
      config: configFor({ keyboard: true, maxTabStops: 12 }),
      openSession: device.openSession,
    });

    const options = mocks.captureScreen.mock.calls[0]?.[2] as CaptureOptions;
    expect(options).toMatchObject({ keyboard: true, maxTabStops: 12, audit: false });
  });

  it('explores when enabled: scans new screens as tap states and drops repeats of default findings', async () => {
    const menuButton = node({
      path: '0/0',
      type: 'android.widget.Button',
      role: 'button',
      label: 'Open menu',
      id: 'open_menu',
      bounds: { x: 10, y: 10, width: 48, height: 48 },
      accessible: true,
      actionable: true,
      focusable: true,
    });
    const home = node({}, [menuButton]);
    const menu = node({}, [
      node({
        path: '0/0',
        role: 'menuitem',
        label: 'Profile',
        id: 'profile',
        accessible: true,
        actionable: true,
      }),
    ]);
    const device = fakeDevice('android', { home, afterTap: menu });
    mocks.engines.list = [
      engine('engine-native', (ctx) =>
        ctx.state === 'default'
          ? [findingOn(ctx)]
          : [findingOn(ctx), findingOn(ctx, { target: { selector: 'id=profile' } })],
      ),
    ];
    const progress: [string, number][] = [];

    const result = await scanApp({
      config: configFor({ screens: ['app://screen/home'], explore: { enabled: true } }),
      openSession: device.openSession,
      onScreen: (screen, findings) => progress.push([screen, findings]),
      recordDir: 'recordings',
    });

    expect(result.pages).toEqual([
      {
        url: 'app://org.example/home',
        viewport: 'Pixel 8',
        states: ['default', 'tap:id=open_menu'],
      },
    ]);
    // The cart finding is in both states: reported once, on the default state.
    expect(result.findings.map((f) => [f.target.selector, f.page.state])).toEqual([
      ['id=cart_button', 'default'],
      ['id=profile', 'tap:id=open_menu'],
    ]);
    expect(progress).toEqual([['home', 3]]);
    expect(device.calls).toEqual([
      'open app://screen/home',
      'open app://screen/home',
      'tap',
      'back',
      'close',
    ]);
    // Only the default capture is recorded.
    expect(mocks.saveCapture).toHaveBeenCalledTimes(1);
  });

  it('does not explore unless enabled', async () => {
    const menuButton = node({
      path: '0/0',
      role: 'button',
      label: 'Open menu',
      accessible: true,
      actionable: true,
    });
    const device = fakeDevice('android', { home: node({}, [menuButton]), afterTap: emptyScreen });

    const result = await scanApp({ config: configFor(), openSession: device.openSession });

    expect(device.calls).not.toContain('tap');
    expect(result.pages[0]?.states).toEqual(['default']);
  });

  it('records a gap on the explored state the engine reported it from', async () => {
    const menuButton = node({
      path: '0/0',
      type: 'android.widget.Button',
      role: 'button',
      label: 'Open menu',
      id: 'open_menu',
      bounds: { x: 10, y: 10, width: 48, height: 48 },
      accessible: true,
      actionable: true,
      focusable: true,
    });
    const menu = node({}, [
      node({ path: '0/0', role: 'menuitem', label: 'Profile', accessible: true, actionable: true }),
    ]);
    const device = fakeDevice('android', { home: node({}, [menuButton]), afterTap: menu });
    mocks.engines.list = [
      engine('engine-native', (ctx) => {
        if (ctx.state !== 'default') ctx.reportIncomplete?.('time-budget');
        return [];
      }),
    ];

    const result = await scanApp({
      config: configFor({ screens: ['app://screen/home'], explore: { enabled: true } }),
      openSession: device.openSession,
    });

    expect(result.incompletePages).toEqual([
      {
        url: 'app://org.example/home',
        state: 'tap:id=open_menu',
        viewport: 'Pixel 8',
        engine: 'engine-native',
        reason: 'time-budget',
      },
    ]);
  });
});
