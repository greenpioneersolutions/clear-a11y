import type { Rect } from '@clear-a11y/core';
import type { DeviceSession, NativeNode, Platform, ScreenCapture } from '@clear-a11y/device';
import {
  DESTRUCTIVE_LABEL,
  exploreCandidates,
  exploreScreen,
  screenSignature,
  type CaptureFn,
} from './explore.js';

// The page source parsers are other tasks' code: here the fake session's "XML" is the tree as JSON.
const parsers = vi.hoisted(() => ({
  android: vi.fn((xml: string, _options: { scale: number }) => JSON.parse(xml) as unknown),
  ios: vi.fn((xml: string) => JSON.parse(xml) as unknown),
}));
vi.mock('@clear-a11y/device', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, parseAndroidSource: parsers.android, parseIosSource: parsers.ios };
});

let nextY = 0;
const node = (over: Partial<NativeNode> = {}, children: NativeNode[] = []): NativeNode => ({
  path: '0',
  type: 'android.widget.Button',
  role: 'button',
  label: '',
  text: '',
  bounds: { x: 0, y: (nextY += 50), width: 48, height: 48 },
  accessible: true,
  actionable: true,
  focusable: true,
  focused: false,
  enabled: true,
  visible: true,
  attributes: {},
  children,
  ...over,
});

const screenOf = (...children: NativeNode[]): NativeNode =>
  node(
    {
      type: 'android.widget.FrameLayout',
      role: 'none',
      accessible: false,
      actionable: false,
      focusable: false,
    },
    children.map((c, i) => ({ ...c, path: `0/${i}` })),
  );

const captureOf = (
  root: NativeNode,
  screen = 'home',
  platform: Platform = 'android',
): ScreenCapture => ({
  platform,
  appId: 'org.example',
  screen,
  url: `app://org.example/${screen}`,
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
});

const key = (r: Rect): string => `${r.x},${r.y},${r.width},${r.height}`;

/**
 * A fake app: opening the screen shows `home`; tapping a control whose bounds are in `routes`
 * shows that tree; `back()` returns to `home`. Every call is logged.
 */
function fakeApp(
  home: NativeNode,
  routes: Map<string, NativeNode>,
  options: { platform?: Platform; failTap?: Set<string> } = {},
) {
  const calls: string[] = [];
  let current = home;
  const session: DeviceSession = {
    platform: options.platform ?? 'android',
    appId: 'org.example',
    device: 'Pixel 8',
    scale: async () => {
      calls.push('scale');
      return 2;
    },
    windowSize: async () => ({ width: 400, height: 800 }),
    source: async () => {
      calls.push('source');
      return JSON.stringify(current);
    },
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
    tap: async (bounds) => {
      calls.push(`tap ${key(bounds)}`);
      if (options.failTap?.has(key(bounds))) throw new Error('element went away');
      current = routes.get(key(bounds)) ?? current;
    },
    back: async () => {
      calls.push('back');
      current = home;
    },
    accessibilityAudit: async () => [],
    readWithScreenReader: async () => [],
    close: async () => undefined,
  };
  const captureFn: CaptureFn = async (s) => {
    calls.push('capture');
    const root = JSON.parse(await s.source()) as NativeNode;
    // A capture names the screen itself; exploring must put it back on the scanned screen's URL.
    return captureOf(root, 'reached', s.platform);
  };
  return { session, calls, captureFn };
}

const limits = { maxScreens: 10, maxTaps: 30 };
const link = { name: 'home', link: 'myapp://home' };

beforeEach(() => {
  parsers.android.mockClear();
  parsers.ios.mockClear();
});

describe('DESTRUCTIVE_LABEL', () => {
  it.each([
    'Delete account',
    'Remove item',
    'Sign out',
    'Signout',
    'Log out',
    'Pay now',
    'Purchase',
    'Buy',
    'Place order',
    'Submit',
    'Send message',
    'Call support',
    'Uninstall',
    'Reset settings',
  ])('matches %s', (label) => {
    expect(DESTRUCTIVE_LABEL.test(label)).toBe(true);
  });
  it.each(['Open menu', 'Settings', 'More', 'Next', 'Close'])('does not match %s', (label) => {
    expect(DESTRUCTIVE_LABEL.test(label)).toBe(false);
  });
});

describe('exploreCandidates', () => {
  it('keeps accessible, actionable, visible, enabled, non-text-field, non-destructive controls', () => {
    const root = screenOf(
      node({ label: 'Open menu', id: 'open_menu' }),
      node({ label: 'Delete account' }),
      node({ label: '', id: 'logout_button' }),
      node({ label: '' }, [node({ role: 'text', actionable: false, text: 'Pay now' })]),
      node({ label: 'Name', role: 'textfield' }),
      node({ label: 'Disabled', enabled: false }),
      node({ label: 'Hidden', visible: false }),
      node({ label: 'Plain text', role: 'text', actionable: false }),
      node({ label: 'Not exposed', accessible: false }),
      node({ label: 'Settings', id: 'settings' }),
    );
    expect(exploreCandidates(root).map((n) => n.label)).toEqual(['Open menu', 'Settings']);
  });

  it('never taps a control named in the never-press list every engine shares (#119)', () => {
    const root = screenOf(
      node({ label: 'Open menu', id: 'open_menu' }),
      node({ label: 'Wipe my data' }),
      node({ label: 'Close my account' }),
      node({ label: 'Clear history' }),
      node({ label: 'Donate' }),
      node({ label: 'Check out' }),
      node({ label: 'Unsubscribe' }),
      node({ label: '', id: 'close_account_button' }),
      node({ label: 'Close', id: 'close' }),
    );
    expect(exploreCandidates(root).map((n) => n.label)).toEqual(['Open menu', 'Close']);
  });
});

describe('screenSignature', () => {
  it('ignores order, bounds and hidden elements but not role, label or id', () => {
    const a = screenOf(node({ label: 'A', id: 'a' }), node({ label: 'B' }));
    const reordered = screenOf(node({ label: 'B' }), node({ label: 'A', id: 'a' }));
    const withHidden = screenOf(
      node({ label: 'A', id: 'a' }),
      node({ label: 'B' }),
      node({ label: 'C', visible: false }),
    );
    expect(screenSignature(reordered)).toBe(screenSignature(a));
    expect(screenSignature(withHidden)).toBe(screenSignature(a));
    expect(screenSignature(screenOf(node({ label: 'A', id: 'a' }), node({ label: 'X' })))).not.toBe(
      screenSignature(a),
    );
    expect(
      screenSignature(screenOf(node({ label: 'A', id: 'a', role: 'link' }), node({ label: 'B' }))),
    ).not.toBe(screenSignature(a));
    expect(screenSignature(screenOf(node({ label: 'A', id: 'b' }), node({ label: 'B' })))).not.toBe(
      screenSignature(a),
    );
  });
});

describe('exploreScreen', () => {
  it('taps a control, captures the new screen on the same URL as tap:<selector>, then goes back', async () => {
    const menuButton = node({ label: 'Open menu', id: 'open_menu' });
    const home = screenOf(menuButton);
    const menu = screenOf(node({ label: 'Profile', role: 'menuitem' }));
    const app = fakeApp(home, new Map([[key(menuButton.bounds), menu]]));

    const result = await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    expect(result.errors).toEqual([]);
    expect(result.found).toHaveLength(1);
    expect(result.found[0]?.state).toBe('tap:id=open_menu');
    expect(result.found[0]?.capture.url).toBe('app://org.example/home');
    expect(result.found[0]?.capture.screen).toBe('home');
    expect(result.found[0]?.capture.default.root.children[0]?.label).toBe('Profile');
    expect(app.calls).toEqual([
      'open myapp://home',
      `tap ${key(menuButton.bounds)}`,
      'source',
      'scale',
      'capture',
      'source',
      'back',
    ]);
    expect(parsers.android).toHaveBeenCalledWith(JSON.stringify(menu), { scale: 2 });
  });

  it('uses the type and path selector for controls without an id', async () => {
    const button = node({ label: 'Details', type: 'XCUIElementTypeButton' });
    const home = screenOf(button);
    const details = screenOf(node({ label: 'Details page', role: 'header' }));
    const app = fakeApp(home, new Map([[key(button.bounds), details]]), { platform: 'ios' });

    const result = await exploreScreen(
      app.session,
      { name: 'launch' },
      captureOf(home, 'launch', 'ios'),
      limits,
      app.captureFn,
    );

    expect(result.found.map((f) => f.state)).toEqual(['tap:XCUIElementTypeButton@0/0']);
    // The launch screen has no deep link: it is reopened with a relaunch. iOS needs no scale.
    expect(app.calls[0]).toBe('relaunch');
    expect(app.calls).not.toContain('scale');
    expect(parsers.ios).toHaveBeenCalled();
    expect(parsers.android).not.toHaveBeenCalled();
  });

  it('never taps destructive controls or text fields', async () => {
    const del = node({ label: 'Delete account' });
    const out = node({ label: 'Sign out' });
    const field = node({ label: 'Search', role: 'textfield' });
    const safe = node({ label: 'Help', id: 'help' });
    const home = screenOf(del, out, field, safe);
    const app = fakeApp(home, new Map([[key(safe.bounds), screenOf(node({ label: 'FAQ' }))]]));

    await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    const taps = app.calls.filter((c) => c.startsWith('tap '));
    expect(taps).toEqual([`tap ${key(safe.bounds)}`]);
  });

  it('ignores taps that change nothing or reach a screen already captured', async () => {
    const a = node({ label: 'Open menu', id: 'a' });
    const b = node({ label: 'Menu', id: 'b' });
    const c = node({ label: 'Nothing', id: 'c' });
    const home = screenOf(a, b, c);
    const menu = screenOf(node({ label: 'Profile', role: 'menuitem' }));
    // a and b open the same menu (a fresh tree object, same signature); c changes nothing.
    const app = fakeApp(
      home,
      new Map([
        [key(a.bounds), menu],
        [key(b.bounds), screenOf(node({ label: 'Profile', role: 'menuitem' }))],
      ]),
    );

    const result = await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    expect(result.found.map((f) => f.state)).toEqual(['tap:id=a']);
    expect(app.calls.filter((x) => x === 'capture')).toHaveLength(1);
    expect(app.calls.filter((x) => x.startsWith('tap '))).toHaveLength(3);
    expect(app.calls.filter((x) => x === 'back')).toHaveLength(3);
  });

  it('taps a control only once when two controls share an id', async () => {
    const first = node({ label: 'More', id: 'more' });
    const second = node({ label: 'More', id: 'more' });
    const home = screenOf(first, second);
    const app = fakeApp(home, new Map());

    await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    expect(app.calls.filter((x) => x.startsWith('tap '))).toEqual([`tap ${key(first.bounds)}`]);
  });

  it('stops after maxTaps taps', async () => {
    const buttons = [1, 2, 3, 4, 5].map((i) => node({ label: `Item ${i}`, id: `item_${i}` }));
    const home = screenOf(...buttons);
    const routes = new Map(
      buttons.map((b, i) => [key(b.bounds), screenOf(node({ label: `Page ${i}` }))] as const),
    );
    const app = fakeApp(home, routes);

    const result = await exploreScreen(
      app.session,
      link,
      captureOf(home),
      { maxScreens: 10, maxTaps: 2 },
      app.captureFn,
    );

    expect(app.calls.filter((x) => x.startsWith('tap '))).toHaveLength(2);
    expect(result.found.map((f) => f.state)).toEqual(['tap:id=item_1', 'tap:id=item_2']);
  });

  it('stops tapping once maxScreens new screens are found', async () => {
    const buttons = [1, 2, 3].map((i) => node({ label: `Item ${i}`, id: `item_${i}` }));
    const home = screenOf(...buttons);
    const routes = new Map(
      buttons.map((b, i) => [key(b.bounds), screenOf(node({ label: `Page ${i}` }))] as const),
    );
    const app = fakeApp(home, routes);

    const result = await exploreScreen(
      app.session,
      link,
      captureOf(home),
      { maxScreens: 1, maxTaps: 30 },
      app.captureFn,
    );

    expect(result.found).toHaveLength(1);
    expect(app.calls.filter((x) => x.startsWith('tap '))).toHaveLength(1);
  });

  it('records a failing tap, still goes back, and explores the other controls', async () => {
    const broken = node({ label: 'Broken', id: 'broken' });
    const ok = node({ label: 'Works', id: 'works' });
    const home = screenOf(broken, ok);
    const app = fakeApp(home, new Map([[key(ok.bounds), screenOf(node({ label: 'Next page' }))]]), {
      failTap: new Set([key(broken.bounds)]),
    });

    const result = await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    expect(result.errors).toEqual([{ state: 'tap:id=broken', message: 'element went away' }]);
    expect(result.found.map((f) => f.state)).toEqual(['tap:id=works']);
    expect(app.calls.filter((x) => x === 'back')).toHaveLength(2);
  });

  it('records a failing capture and keeps going', async () => {
    const a = node({ label: 'A', id: 'a' });
    const b = node({ label: 'B', id: 'b' });
    const home = screenOf(a, b);
    const app = fakeApp(
      home,
      new Map([
        [key(a.bounds), screenOf(node({ label: 'Page A' }))],
        [key(b.bounds), screenOf(node({ label: 'Page B' }))],
      ]),
    );
    let first = true;
    const captureFn: CaptureFn = async (s, screen) => {
      if (first) {
        first = false;
        throw new Error('capture timed out');
      }
      return app.captureFn(s, screen);
    };

    const result = await exploreScreen(app.session, link, captureOf(home), limits, captureFn);

    expect(result.errors).toEqual([{ state: 'tap:id=a', message: 'capture timed out' }]);
    expect(result.found.map((f) => f.state)).toEqual(['tap:id=b']);
  });

  it('does nothing on a screen without candidates', async () => {
    const home = screenOf(node({ label: 'Title', role: 'header', actionable: false }));
    const app = fakeApp(home, new Map());

    const result = await exploreScreen(app.session, link, captureOf(home), limits, app.captureFn);

    expect(result).toEqual({ found: [], errors: [] });
    expect(app.calls).toEqual([]);
  });
});
