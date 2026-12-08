import type { ExecFn, Logger, Platform } from '../types.js';
import { sleep } from './controls.js';
import {
  SESSION_START_MIN_MS,
  appiumStatus,
  hasAppContent,
  isTimeout,
  openSession,
  sessionStartTimeout,
} from './session.js';

// Settling and TalkBack pauses must not wait on the wall clock in unit tests.
vi.mock('./controls.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./controls.js')>()),
  sleep: vi.fn(async (_ms: number): Promise<void> => undefined),
}));

const sleepMock = vi.mocked(sleep);

interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Reply = { status?: number; value: unknown };
/** Returns a reply to override the default, or undefined to use it. */
type Handler = (call: Call) => Reply | undefined;

const ANDROID_CAPS = {
  platformName: 'Android',
  deviceName: 'emulator-5554',
  udid: 'emulator-5554',
  platformVersion: '15',
};
const IOS_CAPS = {
  platformName: 'iOS',
  deviceName: 'iPhone 16',
  platformVersion: '18.2',
  udid: 'SIM-1',
};

/** Page sources of the fixture's first screen: the app has drawn its own content. */
const ANDROID_HOME =
  '<hierarchy><node package="org.cleara11y.fixture" text="Home" class="android.widget.TextView"/></hierarchy>';
const IOS_HOME =
  '<AppiumAUT><XCUIElementTypeApplication label="Fixture"><XCUIElementTypeStaticText label="Home"/></XCUIElementTypeApplication></AppiumAUT>';

function defaultReply(call: Call, platform: Platform): Reply {
  if (call.method === 'POST' && call.path === '/session') {
    return {
      value: { sessionId: 'S1', capabilities: platform === 'android' ? ANDROID_CAPS : IOS_CAPS },
    };
  }
  if (call.path === '/session/S1/execute/sync') {
    const script = (call.body as { script: string }).script;
    if (script === 'mobile: deviceInfo') {
      return { value: { model: 'Pixel 8', platformVersion: '15', displayDensity: 480 } };
    }
    if (script === 'mobile: deviceScreenInfo') return { value: { scale: 3 } };
    return { value: null };
  }
  if (call.path === '/session/S1/source') {
    return { value: platform === 'android' ? ANDROID_HOME : IOS_HOME };
  }
  if (call.path === '/session/S1/window/rect') {
    return {
      value:
        platform === 'android'
          ? { x: 0, y: 0, width: 1080, height: 2400 }
          : { x: 0, y: 0, width: 390, height: 844 },
    };
  }
  if (call.path === '/session/S1/orientation' && call.method === 'GET') {
    return { value: 'PORTRAIT' };
  }
  return { value: null };
}

/** A fake Appium server: records every request and answers from `handler` or the defaults. */
function fakeAppium(platform: Platform, handler: Handler = () => undefined) {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call: Call = {
      method: init?.method ?? 'GET',
      path: new URL(url).pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const reply = handler(call) ?? defaultReply(call, platform);
    return new Response(JSON.stringify({ value: reply.value }), { status: reply.status ?? 200 });
  };
  return { calls, fetch: fetchFn };
}

type ExecCall = { command: string; args: string[]; timeoutMs?: number };

function fakeExec(fail?: (command: string, args: readonly string[]) => boolean, stdout = '') {
  const calls: ExecCall[] = [];
  const exec: ExecFn = async (command, args, options) => {
    calls.push({ command, args: [...args], timeoutMs: options?.timeoutMs });
    if (fail?.(command, args)) throw new Error(`${command} failed`);
    return { stdout: args.includes('logcat') && args.includes('-d') ? stdout : '', stderr: '' };
  };
  return { calls, exec };
}

function fakeLog() {
  const entries: { level: keyof Logger; message: string }[] = [];
  const at =
    (level: keyof Logger) =>
    (message: string): void => {
      entries.push({ level, message });
    };
  const log: Logger = {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
  };
  return { entries, log };
}

async function open(
  platform: Platform,
  extra: {
    app?: string;
    device?: string;
    handler?: Handler;
    exec?: ReturnType<typeof fakeExec>;
    now?: () => number;
  } = {},
) {
  const appium = fakeAppium(platform, extra.handler);
  const exec = extra.exec ?? fakeExec();
  const logs = fakeLog();
  const session = await openSession({
    appiumUrl: 'http://127.0.0.1:4723/',
    platform,
    appId: 'org.cleara11y.fixture',
    app: extra.app,
    device: extra.device,
    timeoutMs: 30_000,
    log: logs.log,
    fetch: appium.fetch,
    exec: exec.exec,
    now: extra.now,
  });
  return { session, calls: appium.calls, execCalls: exec.calls, logs: logs.entries };
}

const executed = (calls: Call[], script?: string) =>
  calls
    .filter((c) => c.path === '/session/S1/execute/sync')
    .map((c) => c.body as { script: string; args: Record<string, unknown>[] })
    .filter((b) => script === undefined || b.script === script);

beforeEach(() => {
  sleepMock.mockClear();
});

describe('appiumStatus', () => {
  const statusFetch =
    (reply: { status?: number; body: unknown }, urls: string[] = []): typeof fetch =>
    async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
    };

  it('is ok with the server version when Appium is ready', async () => {
    const urls: string[] = [];
    const status = await appiumStatus(
      'http://127.0.0.1:4723/',
      statusFetch({ body: { value: { ready: true, build: { version: '2.11.3' } } } }, urls),
    );
    expect(status).toEqual({ ok: true, version: '2.11.3' });
    expect(urls).toEqual(['http://127.0.0.1:4723/status']);
  });

  it('reports an unknown version when the build is missing', async () => {
    await expect(
      appiumStatus('http://a.test', statusFetch({ body: { value: {} } })),
    ).resolves.toEqual({ ok: true, version: 'unknown' });
  });

  it('is not ok when Appium says it is not ready', async () => {
    const status = await appiumStatus(
      'http://a.test',
      statusFetch({ body: { value: { ready: false, message: 'still starting' } } }),
    );
    expect(status.ok).toBe(false);
    expect(status.ok ? '' : status.reason).toContain('http://a.test');
    expect(status.ok ? '' : status.reason).toContain('still starting');
  });

  it('never throws when the server does not answer', async () => {
    const failing: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(appiumStatus('http://127.0.0.1:4723', failing)).resolves.toEqual({
      ok: false,
      reason:
        'Appium is not answering at http://127.0.0.1:4723 (fetch failed). Start it with `npx appium`.',
    });
  });

  it('is not ok on an HTTP error', async () => {
    const status = await appiumStatus('http://a.test', statusFetch({ status: 500, body: {} }));
    expect(status.ok ? '' : status.reason).toMatch(
      /^Appium is not answering at http:\/\/a\.test \(Appium: HTTP 500: .*\)\. Start it with `npx appium`\.$/,
    );
  });
});

describe('openSession', () => {
  it('starts an Android session with UiAutomator2 capabilities and activates the app', async () => {
    const { session, calls } = await open('android');
    expect(calls[0]).toEqual({
      method: 'POST',
      path: '/session',
      body: {
        capabilities: {
          alwaysMatch: {
            platformName: 'Android',
            'appium:automationName': 'UiAutomator2',
            'appium:noReset': true,
            'appium:disableWindowAnimation': true,
            'appium:newCommandTimeout': 300,
          },
          firstMatch: [{}],
        },
      },
    });
    expect(executed(calls, 'mobile: activateApp')).toEqual([
      { script: 'mobile: activateApp', args: [{ appId: 'org.cleara11y.fixture' }] },
    ]);
    expect(session.platform).toBe('android');
    expect(session.appId).toBe('org.cleara11y.fixture');
  });

  it('adds the app build and device name to Android capabilities when given', async () => {
    const { calls } = await open('android', { app: '/b/app-debug.apk', device: 'Pixel_8' });
    const caps = (calls[0].body as { capabilities: { alwaysMatch: Record<string, unknown> } })
      .capabilities.alwaysMatch;
    expect(caps['appium:app']).toBe('/b/app-debug.apk');
    expect(caps['appium:deviceName']).toBe('Pixel_8');
  });

  it('starts an iOS session with XCUITest capabilities and no activateApp', async () => {
    const { calls, session } = await open('ios');
    expect(
      (calls[0].body as { capabilities: { alwaysMatch: Record<string, unknown> } }).capabilities
        .alwaysMatch,
    ).toEqual({
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:bundleId': 'org.cleara11y.fixture',
      'appium:noReset': true,
      'appium:newCommandTimeout': 300,
    });
    expect(executed(calls, 'mobile: activateApp')).toEqual([]);
    expect(session.platform).toBe('ios');
  });

  it('adds the app build and simulator name to iOS capabilities when given', async () => {
    const { calls } = await open('ios', { app: '/b/Fixture.app', device: 'iPhone 16' });
    const caps = (calls[0].body as { capabilities: { alwaysMatch: Record<string, unknown> } })
      .capabilities.alwaysMatch;
    expect(caps).toMatchObject({
      'appium:app': '/b/Fixture.app',
      'appium:deviceName': 'iPhone 16',
    });
  });

  it('labels the Android device from mobile: deviceInfo', async () => {
    const { session } = await open('android');
    expect(session.device).toBe('Pixel 8 (Android 15)');
  });

  it('labels the iOS device from the returned capabilities', async () => {
    const { session } = await open('ios');
    expect(session.device).toBe('iPhone 16 (iOS 18.2)');
  });

  it('reads prefixed capabilities and deviceUDID too', async () => {
    const exec = fakeExec();
    const { session } = await open('ios', {
      exec,
      handler: (c) =>
        c.path === '/session'
          ? {
              value: {
                sessionId: 'S1',
                capabilities: {
                  'appium:deviceName': 'iPad Air',
                  'appium:platformVersion': '17.5',
                  deviceUDID: 'SIM-9',
                },
              },
            }
          : undefined,
    });
    expect(session.device).toBe('iPad Air (iOS 17.5)');
    await session.setFontScale(2);
    expect(exec.calls[0].args).toEqual([
      'simctl',
      'ui',
      'SIM-9',
      'content_size',
      'accessibility-large',
    ]);
  });

  it('deletes the session when setup after creation fails', async () => {
    const appium = fakeAppium('android', (c) =>
      c.path === '/session/S1/execute/sync' &&
      (c.body as { script: string }).script === 'mobile: activateApp'
        ? { status: 500, value: { error: 'unknown error', message: 'app not installed' } }
        : undefined,
    );
    await expect(
      openSession({
        appiumUrl: 'http://a.test',
        platform: 'android',
        appId: 'org.cleara11y.fixture',
        timeoutMs: 1000,
        fetch: appium.fetch,
        exec: fakeExec().exec,
      }),
    ).rejects.toThrow('Appium: unknown error: app not installed');
    expect(appium.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/session/S1' });
  });

  it('fails with the Appium error when the session cannot start', async () => {
    const appium = fakeAppium('android', (c) =>
      c.path === '/session'
        ? { status: 500, value: { error: 'session not created', message: 'no device' } }
        : undefined,
    );
    await expect(
      openSession({
        appiumUrl: 'http://a.test',
        platform: 'android',
        appId: 'x',
        timeoutMs: 1000,
        fetch: appium.fetch,
      }),
    ).rejects.toThrow('Appium: session not created: no device');
  });
});

describe('DeviceSession', () => {
  describe('scale and window size', () => {
    it('Android: density / 160 from deviceInfo, cached', async () => {
      const { session, calls } = await open('android');
      await expect(session.scale()).resolves.toBe(3);
      await expect(session.scale()).resolves.toBe(3);
      expect(executed(calls, 'mobile: deviceInfo')).toHaveLength(1);
    });

    it('Android: divides the window rect by the scale', async () => {
      const { session, calls } = await open('android');
      await expect(session.windowSize()).resolves.toEqual({ width: 360, height: 800 });
      expect(calls.at(-1)).toMatchObject({ method: 'GET', path: '/session/S1/window/rect' });
    });

    it('iOS: scale from deviceScreenInfo, cached; window size in points', async () => {
      const { session, calls } = await open('ios');
      await expect(session.scale()).resolves.toBe(3);
      await expect(session.scale()).resolves.toBe(3);
      expect(executed(calls, 'mobile: deviceScreenInfo')).toHaveLength(1);
      await expect(session.windowSize()).resolves.toEqual({ width: 390, height: 844 });
    });

    it('rejects a device that reports no usable density', async () => {
      const { session } = await open('android', {
        handler: (c) =>
          (c.body as { script?: string } | undefined)?.script === 'mobile: deviceInfo'
            ? { value: { model: 'X', platformVersion: '14' } }
            : undefined,
      });
      await expect(session.scale()).rejects.toThrow(/displayDensity/);
    });
  });

  it('returns page source text', async () => {
    const { session } = await open('ios', {
      handler: (c) => (c.path === '/session/S1/source' ? { value: '<AppiumAUT/>' } : undefined),
    });
    await expect(session.source()).resolves.toBe('<AppiumAUT/>');
  });

  it('decodes the base64 screenshot into bytes', async () => {
    const bytes = [0x89, 0x50, 0x4e, 0x47, 0x00, 0xff];
    const { session } = await open('android', {
      handler: (c) =>
        c.path === '/session/S1/screenshot'
          ? { value: Buffer.from(bytes).toString('base64') }
          : undefined,
    });
    const shot = await session.screenshot();
    expect(shot).toBeInstanceOf(Uint8Array);
    expect([...shot]).toEqual(bytes);
  });

  describe('openDeepLink', () => {
    /** Answers page source from a script: one entry per request, the last one repeated. */
    const scripted = (sources: string[]): Handler => {
      let i = 0;
      return (c) =>
        c.path === '/session/S1/source'
          ? { value: sources[Math.min(i++, sources.length - 1)] }
          : undefined;
    };

    it('Android: sends the package with the link', async () => {
      const { session, calls } = await open('android');
      await session.openDeepLink('clearfixture://screen/missing-label');
      expect(executed(calls, 'mobile: deepLink')).toEqual([
        {
          script: 'mobile: deepLink',
          args: [{ url: 'clearfixture://screen/missing-label', package: 'org.cleara11y.fixture' }],
        },
      ]);
    });

    it('iOS: sends the bundle id with the link', async () => {
      const { session, calls } = await open('ios');
      await session.openDeepLink('clearfixture://screen/contrast');
      expect(executed(calls, 'mobile: deepLink')).toEqual([
        {
          script: 'mobile: deepLink',
          args: [{ url: 'clearfixture://screen/contrast', bundleId: 'org.cleara11y.fixture' }],
        },
      ]);
    });

    it('waits for the screen to change before settling, so it never captures the old screen', async () => {
      // open(): ready on the first source, settled on the second.
      // openDeepLink: "before", then the old screen twice more, then the new one settles.
      const { session, calls } = await open('android', {
        handler: scripted([
          ANDROID_HOME,
          ANDROID_HOME,
          ANDROID_HOME,
          ANDROID_HOME,
          ANDROID_HOME,
          '<b/>',
          '<b/>',
        ]),
      });
      calls.length = 0;
      sleepMock.mockClear();
      await session.openDeepLink('clearfixture://screen/missing-label');
      const sources = calls.filter((c) => c.path === '/session/S1/source');
      expect(sources).toHaveLength(5);
      expect(sleepMock.mock.calls).toEqual([[300], [300], [300], [300]]);
    });

    it('settles as soon as two consecutive sources match after the change', async () => {
      const { session, calls } = await open('android', {
        handler: scripted([
          ANDROID_HOME,
          ANDROID_HOME,
          ANDROID_HOME,
          '<a/>',
          '<b/>',
          '<b/>',
          '<c/>',
        ]),
      });
      calls.length = 0;
      await session.openDeepLink('clearfixture://screen/home');
      // before, <a/> (changed), <b/>, <b/> (settled)
      expect(calls.filter((c) => c.path === '/session/S1/source')).toHaveLength(4);
    });

    it('gives up waiting for a change after 3 seconds (a link to the screen already shown)', async () => {
      const { session, calls } = await open('android');
      calls.length = 0;
      sleepMock.mockClear();
      await session.openDeepLink('clearfixture://screen/home');
      expect(sleepMock).toHaveBeenCalledTimes(10);
      expect(calls.filter((c) => c.path === '/session/S1/source')).toHaveLength(11);
    });

    it('stops settling after 3 seconds of polling when the screen keeps changing', async () => {
      let n = 0;
      const { session } = await open('android', {
        handler: (c) =>
          c.path === '/session/S1/source'
            ? {
                value:
                  n === 0
                    ? (n++, ANDROID_HOME)
                    : `<node package="org.cleara11y.fixture" text="n${n++}"/>`,
              }
            : undefined,
      });
      sleepMock.mockClear();
      await session.openDeepLink('clearfixture://screen/home');
      // one poll to see the change, then at most 10 settle polls
      expect(sleepMock).toHaveBeenCalledTimes(11);
    });

    it('counts the time Appium takes to answer, not only the sleeps, toward the 3 seconds', async () => {
      let clock = 0;
      let n = 0;
      const { session } = await open('android', {
        now: () => clock,
        handler: (c) => {
          if (c.path !== '/session/S1/source') return undefined;
          clock += 1_000; // a slow device: each page source takes 1 s
          return { value: `<node package="org.cleara11y.fixture" text="n${n++}"/>` };
        },
      });
      sleepMock.mockClear();
      await session.openDeepLink('clearfixture://screen/home');
      // one poll to see the change, then settling stops once 3 s have passed: 3 polls, not 10
      expect(sleepMock).toHaveBeenCalledTimes(4);
    });
  });

  describe('waiting for the app to start', () => {
    it('polls until the app has drawn its own content, then settles', async () => {
      let n = 0;
      const sources = [
        '<hierarchy/>',
        '<hierarchy><node package="com.android.systemui" text="12:00"/></hierarchy>',
        ANDROID_HOME,
      ];
      const { calls } = await open('android', {
        handler: (c) =>
          c.path === '/session/S1/source' ? { value: sources[Math.min(n++, 2)] } : undefined,
      });
      // blank, system UI only, app content (ready), app content again (settled)
      expect(calls.filter((c) => c.path === '/session/S1/source')).toHaveLength(4);
    });

    it('warns and carries on when the app shows nothing for 20 seconds', async () => {
      const { logs } = await open('android', {
        handler: (c) => (c.path === '/session/S1/source' ? { value: '<hierarchy/>' } : undefined),
      });
      expect(sleepMock).toHaveBeenCalledTimes(67);
      expect(logs.some((l) => l.level === 'warn' && /no content after 20 s/.test(l.message))).toBe(
        true,
      );
    });

    it('stops after 20 seconds of real time when each page source is slow', async () => {
      let clock = 0;
      const { logs, calls } = await open('android', {
        now: () => clock,
        handler: (c) => {
          if (c.path !== '/session/S1/source') return undefined;
          clock += 5_000; // a busy emulator: each page source takes 5 s
          return { value: '<hierarchy/>' };
        },
      });
      // 4 polls take 20 s; counting only the sleeps would have polled 67 times (over 5 minutes)
      expect(calls.filter((c) => c.path === '/session/S1/source')).toHaveLength(4);
      expect(sleepMock).toHaveBeenCalledTimes(4);
      expect(logs.some((l) => l.level === 'warn' && /no content after 20 s/.test(l.message))).toBe(
        true,
      );
    });

    it('deletes the session when reading the source fails while waiting', async () => {
      const appium = fakeAppium('android', (c) =>
        c.path === '/session/S1/source'
          ? { status: 500, value: { error: 'unknown error', message: 'boom' } }
          : undefined,
      );
      await expect(
        openSession({
          appiumUrl: 'http://127.0.0.1:4723',
          platform: 'android',
          appId: 'org.cleara11y.fixture',
          timeoutMs: 30_000,
          fetch: appium.fetch,
          exec: fakeExec().exec,
        }),
      ).rejects.toThrow(/boom/);
      expect(appium.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/session/S1' });
    });
  });

  describe('hasAppContent', () => {
    it('reads an attribute after an empty one, and ignores a stray "<" before a tag', () => {
      expect(
        hasAppContent(
          '<a <node package="org.cleara11y.fixture" text="" content-desc="Cart"/>',
          'android',
          'org.cleara11y.fixture',
        ),
      ).toBe(true);
    });

    it('Android: needs text or content-desc on an element of the app package', () => {
      expect(hasAppContent(ANDROID_HOME, 'android', 'org.cleara11y.fixture')).toBe(true);
      expect(
        hasAppContent(
          '<node package="org.cleara11y.fixture" content-desc="Cart"/>',
          'android',
          'org.cleara11y.fixture',
        ),
      ).toBe(true);
      expect(
        hasAppContent(
          '<node package="org.cleara11y.fixture" text=""/>',
          'android',
          'org.cleara11y.fixture',
        ),
      ).toBe(false);
      expect(
        hasAppContent(
          '<node package="com.android.systemui" text="12:00"/>',
          'android',
          'org.cleara11y.fixture',
        ),
      ).toBe(false);
      expect(
        hasAppContent(
          '<node package="org.cleara11y.fixture" text="   "/>',
          'android',
          'org.cleara11y.fixture',
        ),
      ).toBe(false);
    });

    it('iOS: needs a labeled element other than the application itself', () => {
      expect(hasAppContent(IOS_HOME, 'ios', 'org.cleara11y.fixture')).toBe(true);
      expect(
        hasAppContent(
          '<XCUIElementTypeApplication label="Fixture"></XCUIElementTypeApplication>',
          'ios',
          'org.cleara11y.fixture',
        ),
      ).toBe(false);
    });
  });

  it('relaunch terminates then activates the app and settles', async () => {
    const { session, calls } = await open('ios');
    calls.length = 0;
    await session.relaunch();
    const scripts = executed(calls).map((b) => b.script);
    expect(scripts).toEqual(['mobile: terminateApp', 'mobile: activateApp']);
    expect(executed(calls)[0].args).toEqual([{ bundleId: 'org.cleara11y.fixture' }]);
    expect(calls.at(-1)?.path).toBe('/session/S1/source');
  });

  it('relaunch passes appId on Android', async () => {
    const { session, calls } = await open('android');
    calls.length = 0;
    await session.relaunch();
    expect(executed(calls)).toEqual([
      { script: 'mobile: terminateApp', args: [{ appId: 'org.cleara11y.fixture' }] },
      { script: 'mobile: activateApp', args: [{ appId: 'org.cleara11y.fixture' }] },
    ]);
  });

  describe('setFontScale', () => {
    it('Android: writes font_scale with adb on the session device, then settles', async () => {
      const { session, execCalls, calls } = await open('android');
      calls.length = 0;
      await session.setFontScale(2);
      expect(execCalls).toEqual([
        {
          command: 'adb',
          args: ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'font_scale', '2'],
          timeoutMs: 30_000,
        },
      ]);
      expect(calls.filter((c) => c.path === '/session/S1/source').length).toBeGreaterThanOrEqual(2);
    });

    it('iOS: sets the simulator content size category', async () => {
      const { session, execCalls } = await open('ios');
      await session.setFontScale(1.3);
      expect(execCalls).toEqual([
        {
          command: 'xcrun',
          args: ['simctl', 'ui', 'SIM-1', 'content_size', 'extra-extra-large'],
          timeoutMs: 30_000,
        },
      ]);
    });

    it('iOS: uses the booted simulator when no udid came back', async () => {
      const exec = fakeExec();
      const { session } = await open('ios', {
        exec,
        handler: (c) =>
          c.path === '/session'
            ? { value: { sessionId: 'S1', capabilities: { deviceName: 'iPhone 16' } } }
            : undefined,
      });
      await session.setFontScale(1);
      expect(exec.calls[0].args).toEqual(['simctl', 'ui', 'booted', 'content_size', 'large']);
    });

    it('rejects a scale that is not a positive number', async () => {
      const { session, execCalls } = await open('android');
      await expect(session.setFontScale(0)).rejects.toThrow(/positive/);
      await expect(session.setFontScale(Number.NaN)).rejects.toThrow(/positive/);
      expect(execCalls).toEqual([]);
    });

    it('propagates a failing adb command', async () => {
      const { session } = await open('android', { exec: fakeExec(() => true) });
      await expect(session.setFontScale(2)).rejects.toThrow('adb failed');
    });
  });

  describe('orientation', () => {
    it('Android: turns auto-rotate off and writes user_rotation with adb, then settles', async () => {
      const { session, calls, execCalls } = await open('android');
      calls.length = 0;
      await session.setOrientation('landscape');
      await session.setOrientation('portrait');
      expect(execCalls.map((c) => c.args)).toEqual([
        ['-s', 'emulator-5554', 'shell', 'settings', 'get', 'system', 'accelerometer_rotation'],
        [
          '-s',
          'emulator-5554',
          'shell',
          'settings',
          'put',
          'system',
          'accelerometer_rotation',
          '0',
        ],
        ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'user_rotation', '1'],
        [
          '-s',
          'emulator-5554',
          'shell',
          'settings',
          'put',
          'system',
          'accelerometer_rotation',
          '0',
        ],
        ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'user_rotation', '0'],
      ]);
      // No W3C rotation: it skips a request for the orientation the screen already reports.
      expect(calls.filter((c) => c.path === '/session/S1/orientation')).toEqual([]);
      expect(calls.some((c) => c.path === '/session/S1/source')).toBe(true);
    });

    it('Android: a failing adb rotation is logged as refused, not thrown', async () => {
      const { session, logs } = await open('android', { exec: fakeExec(() => true) });
      await expect(session.setOrientation('landscape')).resolves.toBeUndefined();
      expect(logs).toContainEqual({
        level: 'debug',
        message: expect.stringContaining('Rotation to landscape was refused'),
      });
    });

    it('iOS: rotates with W3C orientation', async () => {
      const { session, calls, execCalls } = await open('ios');
      await session.setOrientation('landscape');
      expect(calls).toContainEqual({
        method: 'POST',
        path: '/session/S1/orientation',
        body: { orientation: 'LANDSCAPE' },
      });
      expect(execCalls).toEqual([]);
    });

    it('swallows a refused rotation and logs it at debug', async () => {
      const { session, logs } = await open('ios', {
        handler: (c) =>
          c.path === '/session/S1/orientation' && c.method === 'POST'
            ? { status: 500, value: { error: 'unknown error', message: 'orientation is locked' } }
            : undefined,
      });
      await expect(session.setOrientation('landscape')).resolves.toBeUndefined();
      expect(logs).toContainEqual({
        level: 'debug',
        message: expect.stringContaining('orientation is locked'),
      });
    });

    it('reads the current orientation', async () => {
      const { session } = await open('android');
      await expect(session.orientation()).resolves.toBe('portrait');
      const landscape = await open('android', {
        handler: (c) =>
          c.path === '/session/S1/orientation' && c.method === 'GET'
            ? { value: 'LANDSCAPE' }
            : undefined,
      });
      await expect(landscape.session.orientation()).resolves.toBe('landscape');
    });
  });

  describe('pressTab', () => {
    it('Android: presses the Tab keycode', async () => {
      const { session, calls } = await open('android');
      await session.pressTab();
      expect(executed(calls, 'mobile: pressKey')).toEqual([
        { script: 'mobile: pressKey', args: [{ keycode: 61 }] },
      ]);
    });

    it('iOS: throws because keyboard walks are Android only', async () => {
      const { session } = await open('ios');
      await expect(session.pressTab()).rejects.toThrow('Keyboard walks are Android only');
    });
  });

  describe('tap', () => {
    const actionsOf = (calls: Call[]) =>
      calls.filter((c) => c.path === '/session/S1/actions' && c.method === 'POST');
    const bounds = { x: 10, y: 20, width: 40, height: 40 };

    it('Android: taps the center in pixels (points × scale)', async () => {
      const { session, calls } = await open('android');
      await session.tap(bounds);
      const [call] = actionsOf(calls);
      expect(call.body).toEqual({
        actions: [
          {
            type: 'pointer',
            id: 'finger1',
            parameters: { pointerType: 'touch' },
            actions: [
              { type: 'pointerMove', duration: 0, origin: 'viewport', x: 90, y: 120 },
              { type: 'pointerDown', button: 0 },
              { type: 'pause', duration: 50 },
              { type: 'pointerUp', button: 0 },
            ],
          },
        ],
      });
      expect(calls.at(-1)?.path).toBe('/session/S1/source');
    });

    it('iOS: taps the center in points', async () => {
      const { session, calls } = await open('ios');
      await session.tap({ x: 0, y: 0, width: 45, height: 45 });
      const body = actionsOf(calls)[0].body as {
        actions: { actions: { x?: number; y?: number }[] }[];
      };
      expect(body.actions[0].actions[0]).toMatchObject({ x: 23, y: 23 });
    });
  });

  describe('back', () => {
    it('Android: presses system back', async () => {
      const { session, calls } = await open('android');
      await session.back();
      expect(calls).toContainEqual({ method: 'POST', path: '/session/S1/back', body: {} });
    });

    it('iOS: does nothing', async () => {
      const { session, calls } = await open('ios');
      const before = calls.length;
      await session.back();
      expect(calls).toHaveLength(before);
    });
  });

  describe('accessibilityAudit', () => {
    it('iOS: maps the Xcode audit', async () => {
      const { session, calls } = await open('ios', {
        handler: (c) =>
          (c.body as { script?: string } | undefined)?.script ===
          'mobile: performAccessibilityAudit'
            ? {
                value: [
                  {
                    auditType: 'XCUIAccessibilityAuditTypeContrast',
                    compactDescription: 'Contrast failed',
                    element: {
                      label: 'Terms apply',
                      name: 'low_contrast_text',
                      rect: { x: 16, y: 300, width: 120, height: 18 },
                    },
                  },
                ],
              }
            : undefined,
      });
      await expect(session.accessibilityAudit()).resolves.toEqual([
        {
          type: 'contrast',
          description: 'Contrast failed',
          label: 'Terms apply',
          id: 'low_contrast_text',
          bounds: { x: 16, y: 300, width: 120, height: 18 },
        },
      ]);
      expect(executed(calls, 'mobile: performAccessibilityAudit')[0].args).toEqual([{}]);
    });

    it('iOS: warns once and returns [] when the command is unknown', async () => {
      const { session, calls, logs } = await open('ios', {
        handler: (c) =>
          (c.body as { script?: string } | undefined)?.script ===
          'mobile: performAccessibilityAudit'
            ? {
                status: 404,
                value: { error: 'unknown method', message: 'Unknown mobile command' },
              }
            : undefined,
      });
      await expect(session.accessibilityAudit()).resolves.toEqual([]);
      await expect(session.accessibilityAudit()).resolves.toEqual([]);
      expect(logs.filter((l) => l.level === 'warn')).toHaveLength(1);
      expect(executed(calls, 'mobile: performAccessibilityAudit')).toHaveLength(1);
    });

    it('iOS: other audit errors propagate', async () => {
      const { session } = await open('ios', {
        handler: (c) =>
          (c.body as { script?: string } | undefined)?.script ===
          'mobile: performAccessibilityAudit'
            ? { status: 404, value: { error: 'invalid session id', message: 'gone' } }
            : undefined,
      });
      await expect(session.accessibilityAudit()).rejects.toThrow('invalid session id');
    });

    it('Android: returns [] without asking Appium', async () => {
      const { session, calls } = await open('android');
      const before = calls.length;
      await expect(session.accessibilityAudit()).resolves.toEqual([]);
      expect(calls).toHaveLength(before);
    });
  });

  describe('readWithScreenReader', () => {
    const adb = (...args: string[]) => ['-s', 'emulator-5554', ...args];
    const enable = [
      adb(
        'shell',
        'settings',
        'put',
        'secure',
        'enabled_accessibility_services',
        'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService',
      ),
      adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1'),
    ];
    const restore = [
      adb('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', '""'),
      adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '0'),
    ];
    const swipe = adb('shell', 'input', 'swipe', '216', '1200', '864', '1200', '120');

    it('Android: enables TalkBack, swipes, reads the log and restores', async () => {
      const exec = fakeExec(
        undefined,
        [
          'V TalkBack: Speaking: Send, button',
          'V TalkBack: Speaking: Terms apply',
          'V TalkBack: Speaking: Send, button',
        ].join('\n'),
      );
      const { session } = await open('android', { exec });
      await expect(session.readWithScreenReader(2)).resolves.toEqual([
        'Send, button',
        'Terms apply',
      ]);
      expect(exec.calls.map((c) => c.args)).toEqual([
        ...enable,
        adb('logcat', '-c'),
        swipe,
        swipe,
        adb('logcat', '-d', '-s', 'TalkBack:V'),
        ...restore,
      ]);
      expect(exec.calls.every((c) => c.command === 'adb')).toBe(true);
      expect(sleepMock.mock.calls.filter(([ms]) => ms === 600)).toHaveLength(2);
    });

    it('restores TalkBack settings even when a swipe fails', async () => {
      let swipes = 0;
      const exec = fakeExec((_command, args) => args.includes('swipe') && ++swipes === 2);
      const { session } = await open('android', { exec });
      await expect(session.readWithScreenReader(5)).rejects.toThrow('adb failed');
      const ran = exec.calls.map((c) => c.args);
      expect(ran.slice(-2)).toEqual(restore);
      expect(ran.filter((a) => a.includes('swipe'))).toHaveLength(2);
      expect(ran).not.toContainEqual(adb('logcat', '-d', '-s', 'TalkBack:V'));
    });

    it('keeps the original error when restoring also fails', async () => {
      const exec = fakeExec(
        (_command, args) => args.includes('swipe') || args.includes('""') || args.includes('0'),
      );
      const { session, logs } = await open('android', { exec });
      await expect(session.readWithScreenReader(3)).rejects.toThrow('adb failed');
      expect(exec.calls.map((c) => c.args).slice(-2)).toEqual(restore);
      expect(logs.filter((l) => l.level === 'warn').length).toBeGreaterThanOrEqual(1);
    });

    it('does nothing for zero stops', async () => {
      const { session, execCalls } = await open('android');
      await expect(session.readWithScreenReader(0)).resolves.toEqual([]);
      expect(execCalls).toEqual([]);
    });

    it('iOS: returns [] without running anything', async () => {
      const { session, execCalls } = await open('ios');
      await expect(session.readWithScreenReader(10)).resolves.toEqual([]);
      expect(execCalls).toEqual([]);
    });
  });

  describe('close', () => {
    it('Android: restores text size and portrait (with adb), then deletes the session', async () => {
      const { session, calls, execCalls } = await open('android');
      calls.length = 0;
      await session.close();
      expect(execCalls.map((c) => c.args)).toEqual([
        ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'font_scale', '1'],
        ['-s', 'emulator-5554', 'shell', 'settings', 'get', 'system', 'accelerometer_rotation'],
        [
          '-s',
          'emulator-5554',
          'shell',
          'settings',
          'put',
          'system',
          'accelerometer_rotation',
          '0',
        ],
        ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'user_rotation', '0'],
      ]);
      expect(calls.at(-1)).toEqual({ method: 'DELETE', path: '/session/S1', body: undefined });
    });

    it('Android: turns auto-rotate back on when it was on before the scan rotated', async () => {
      const exec: ExecFn = async (_command, args) => ({
        stdout: args.includes('get') ? '1\n' : '',
        stderr: '',
      });
      const recorded: string[][] = [];
      const { session } = await open('android', {
        exec: {
          calls: [],
          exec: async (command, args, options) => {
            recorded.push([...args]);
            return exec(command, args, options);
          },
        },
      });
      await session.setOrientation('landscape');
      await session.close();
      expect(recorded.at(-1)).toEqual([
        '-s',
        'emulator-5554',
        'shell',
        'settings',
        'put',
        'system',
        'accelerometer_rotation',
        '1',
      ]);
      // Read once, before the first change.
      expect(recorded.filter((a) => a.includes('get'))).toHaveLength(1);
    });

    it('iOS: restores the default content size', async () => {
      const { session, execCalls, calls } = await open('ios');
      await session.close();
      expect(execCalls.map((c) => c.args)).toEqual([
        ['simctl', 'ui', 'SIM-1', 'content_size', 'large'],
      ]);
      expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/session/S1' });
    });

    it('ignores restore errors and still deletes the session', async () => {
      const { session, calls } = await open('android', {
        exec: fakeExec(() => true),
        handler: (c) =>
          c.path === '/session/S1/orientation' && c.method === 'POST'
            ? { status: 500, value: { error: 'unknown error', message: 'locked' } }
            : undefined,
      });
      await expect(session.close()).resolves.toBeUndefined();
      expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/session/S1' });
    });

    it('does not settle while closing and closes only once', async () => {
      const { session, calls } = await open('android');
      calls.length = 0;
      await session.close();
      await session.close();
      expect(calls.filter((c) => c.path === '/session/S1/source')).toHaveLength(0);
      expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    });
  });
});

describe('sessionStartTimeout', () => {
  it('gives starting a session at least SESSION_START_MIN_MS, keeps longer timeouts and 0', () => {
    expect(sessionStartTimeout(120_000)).toBe(SESSION_START_MIN_MS);
    expect(sessionStartTimeout(SESSION_START_MIN_MS * 2)).toBe(SESSION_START_MIN_MS * 2);
    expect(sessionStartTimeout(0)).toBe(0);
  });
});

describe('isTimeout', () => {
  it('recognizes our timeout and Node fetch header timeouts, also as a cause', () => {
    const abort = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    });
    const headers = Object.assign(new Error('Headers Timeout Error'), {
      name: 'HeadersTimeoutError',
      code: 'UND_ERR_HEADERS_TIMEOUT',
    });
    expect(isTimeout(abort)).toBe(true);
    expect(isTimeout(new TypeError('fetch failed', { cause: headers }))).toBe(true);
    expect(isTimeout(new Error('Appium: session not created: boom'))).toBe(false);
    expect(isTimeout('timeout')).toBe(false);
  });
});
