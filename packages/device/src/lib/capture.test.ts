import type {
  CaptureOptions,
  DeviceSession,
  NativeNode,
  Orientation,
  Platform,
  PlatformAuditIssue,
} from '../types.js';
import { parseAndroidSource } from './android-source.js';
import { STUCK_TAB_STOPS, captureScreen, captureSnapshot } from './capture.js';
import { parseIosSource } from './ios-source.js';
import { cropImage } from './pixels.js';

// The page source parsers and the PNG codec are separate units with their own tests. Here the
// fake session's "page source" is a NativeNode serialized as JSON, and a "PNG" is the UTF-8 name
// of the screenshot, so every snapshot, crop and encoded crop says where it came from.
vi.mock('./android-source.js', () => ({
  parseAndroidSource: vi.fn((xml: string): unknown => JSON.parse(xml)),
}));
vi.mock('./ios-source.js', () => ({
  parseIosSource: vi.fn((xml: string): unknown => JSON.parse(xml)),
}));
vi.mock('./pixels.js', () => ({
  decodePng: vi.fn((bytes: Uint8Array) => ({ width: 1000, height: 2000, data: bytes })),
  cropImage: vi.fn((image: { data: Uint8Array }, rect: { width: number; height: number }) => ({
    width: rect.width,
    height: rect.height,
    data: image.data,
  })),
  encodePng: vi.fn((image: { width: number; height: number; data: Uint8Array }) =>
    new TextEncoder().encode(
      `${new TextDecoder().decode(image.data)}@${image.width}x${image.height}`,
    ),
  ),
}));

const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

const node = (
  path: string,
  over: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode => ({
  path,
  type: 'android.widget.Button',
  role: 'button',
  label: '',
  text: '',
  bounds: { x: 0, y: 0, width: 10, height: 10 },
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

interface FakeState {
  fontScale: number;
  orientation: Orientation;
  /** Tab presses so far. */
  tabs: number;
}

interface FakeSetup {
  platform?: Platform;
  scale?: number;
  /** The tree the page source describes in a given device state. */
  tree?: (state: Readonly<FakeState>) => NativeNode;
  /** The app keeps portrait when asked to rotate. */
  refuseLandscape?: boolean;
  audit?: PlatformAuditIssue[];
  spoken?: string[];
  /** Makes a call fail (checked before the call changes any state). */
  fail?: (call: string, state: Readonly<FakeState>) => boolean;
}

interface Fake {
  session: DeviceSession;
  /** Every call, in order: "setFontScale 2", "openDeepLink clearfixture://...", "pressTab". */
  calls: string[];
  state: FakeState;
}

function fakeSession(setup: FakeSetup = {}): Fake {
  const state: FakeState = { fontScale: 1, orientation: 'portrait', tabs: 0 };
  const calls: string[] = [];
  const record = (call: string): void => {
    calls.push(call);
    if (setup.fail?.(call, state)) throw new Error(`${call} failed`);
  };
  const tree = setup.tree ?? ((): NativeNode => node('0'));
  const session: DeviceSession = {
    platform: setup.platform ?? 'android',
    appId: 'org.cleara11y.fixture',
    device: 'Pixel 8 (Android 15)',
    scale: async () => {
      record('scale');
      return setup.scale ?? 2;
    },
    windowSize: async () => {
      record('windowSize');
      return state.orientation === 'landscape'
        ? { width: 800, height: 400 }
        : { width: 400, height: 800 };
    },
    source: async () => {
      record('source');
      return JSON.stringify(tree({ ...state }));
    },
    screenshot: async () => {
      record('screenshot');
      return new TextEncoder().encode(`f${state.fontScale}-${state.orientation}-t${state.tabs}`);
    },
    openDeepLink: async (url) => {
      record(`openDeepLink ${url}`);
    },
    relaunch: async () => {
      record('relaunch');
    },
    setFontScale: async (scale) => {
      record(`setFontScale ${scale}`);
      state.fontScale = scale;
    },
    setOrientation: async (orientation) => {
      record(`setOrientation ${orientation}`);
      if (!(orientation === 'landscape' && setup.refuseLandscape)) state.orientation = orientation;
    },
    orientation: async () => {
      record('orientation');
      return state.orientation;
    },
    pressTab: async () => {
      record('pressTab');
      state.tabs += 1;
    },
    tap: async () => {
      record('tap');
    },
    back: async () => {
      record('back');
    },
    accessibilityAudit: async () => {
      record('accessibilityAudit');
      return setup.audit ?? [];
    },
    readWithScreenReader: async (maxStops) => {
      record(`readWithScreenReader ${maxStops}`);
      return setup.spoken ?? [];
    },
    close: async () => {
      record('close');
    },
  };
  return { session, calls, state };
}

const off: CaptureOptions = {
  fontScales: [],
  orientation: false,
  keyboard: false,
  maxTabStops: 10,
  audit: false,
  screenReaderStops: 0,
};

const LINK = 'clearfixture://screen/keyboard';

/** Calls that change the device or the screen shown, in order. */
const controlCalls = (calls: string[]): string[] =>
  calls.filter((c) =>
    /^(setFontScale|setOrientation|openDeepLink|pressTab|relaunch|accessibilityAudit|readWithScreenReader)/.test(
      c,
    ),
  );

/**
 * Four buttons a..d stacked 100pt apart (a at x 10, y 20, 30×40). After the n-th Tab press the
 * node with id `focus[n - 1]` (or the last entry, once past the end) is focused; undefined
 * entries mean nothing has keyboard focus.
 */
const focusSequence =
  (focus: (string | undefined)[]) =>
  (state: Readonly<FakeState>): NativeNode => {
    const focusedId =
      state.tabs === 0 || focus.length === 0
        ? undefined
        : focus[Math.min(state.tabs, focus.length) - 1];
    return node(
      '0',
      { type: 'android.widget.FrameLayout', role: 'none', focusable: false, actionable: false },
      ['a', 'b', 'c', 'd'].map((id, i) =>
        node(`0/${i}`, {
          id,
          label: id.toUpperCase(),
          focused: id === focusedId,
          bounds: { x: 10, y: 20 + i * 100, width: 30, height: 40 },
        }),
      ),
    );
  };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('captureSnapshot', () => {
  it('parses Android source with the screen scale and records sizes, screenshot and state', async () => {
    const tree = node('0', { label: 'Root' });
    const { session, state } = fakeSession({ scale: 2.625, tree: () => tree });
    state.fontScale = 2;

    const snapshot = await captureSnapshot(session, { fontScale: 2, orientation: 'portrait' });

    expect(parseAndroidSource).toHaveBeenCalledWith(JSON.stringify(tree), { scale: 2.625 });
    expect(parseIosSource).not.toHaveBeenCalled();
    expect(snapshot).toEqual({
      platform: 'android',
      root: tree,
      screen: { width: 400, height: 800 },
      scale: 2.625,
      screenshot: expect.any(Uint8Array),
      orientation: 'portrait',
      fontScale: 2,
    });
    expect(text(snapshot.screenshot)).toBe('f2-portrait-t0');
  });

  it('parses iOS source with the iOS parser', async () => {
    const { session } = fakeSession({ platform: 'ios', scale: 3 });

    const snapshot = await captureSnapshot(session, { fontScale: 1, orientation: 'portrait' });

    expect(parseIosSource).toHaveBeenCalledTimes(1);
    expect(parseAndroidSource).not.toHaveBeenCalled();
    expect(snapshot.platform).toBe('ios');
    expect(snapshot.scale).toBe(3);
  });

  it('reports the orientation the device is in, not the one asked for', async () => {
    const { session } = fakeSession();

    const snapshot = await captureSnapshot(session, { fontScale: 1, orientation: 'landscape' });

    expect(snapshot.orientation).toBe('portrait');
    expect(snapshot.screen).toEqual({ width: 400, height: 800 });
  });

  it('propagates a failing screenshot', async () => {
    const { session } = fakeSession({ fail: (call) => call === 'screenshot' });

    await expect(
      captureSnapshot(session, { fontScale: 1, orientation: 'portrait' }),
    ).rejects.toThrow('screenshot failed');
  });
});

describe('captureScreen', () => {
  it('captures only the default snapshot when every option is off', async () => {
    const { session, calls } = fakeSession();

    const capture = await captureScreen(session, { name: 'missing-label', link: LINK }, off);

    expect(Object.keys(capture).sort()).toEqual([
      'appId',
      'default',
      'device',
      'fontScaled',
      'platform',
      'screen',
      'url',
    ]);
    expect(capture).toMatchObject({
      platform: 'android',
      appId: 'org.cleara11y.fixture',
      screen: 'missing-label',
      url: 'app://org.cleara11y.fixture/missing-label',
      device: 'Pixel 8 (Android 15)',
      fontScaled: [],
    });
    expect(capture.default.fontScale).toBe(1);
    expect(capture.default.orientation).toBe('portrait');
    expect(text(capture.default.screenshot)).toBe('f1-portrait-t0');
    expect(controlCalls(calls)).toEqual([]);
  });

  it('encodes the screen name in the url', async () => {
    const { session } = fakeSession();

    const capture = await captureScreen(session, { name: 'a b' }, off);

    expect(capture.url).toBe('app://org.cleara11y.fixture/a%20b');
    expect(capture.screen).toBe('a b');
  });

  it('captures each larger text size in order, then restores the default text size', async () => {
    const { session, calls, state } = fakeSession();

    const capture = await captureScreen(
      session,
      { name: 'text-scaling' },
      { ...off, fontScales: [1.5, 2] },
    );

    expect(capture.fontScaled.map((s) => s.fontScale)).toEqual([1.5, 2]);
    expect(capture.fontScaled.map((s) => text(s.screenshot))).toEqual([
      'f1.5-portrait-t0',
      'f2-portrait-t0',
    ]);
    expect(capture.default.fontScale).toBe(1);
    expect(text(capture.default.screenshot)).toBe('f1-portrait-t0');
    expect(controlCalls(calls)).toEqual(['setFontScale 1.5', 'setFontScale 2', 'setFontScale 1']);
    expect(state.fontScale).toBe(1);
  });

  it('reopens the link after every text size change, including the restore', async () => {
    const { session, calls } = fakeSession();

    await captureScreen(session, { name: 'text-scaling', link: LINK }, { ...off, fontScales: [2] });

    expect(controlCalls(calls)).toEqual([
      'setFontScale 2',
      `openDeepLink ${LINK}`,
      'setFontScale 1',
      `openDeepLink ${LINK}`,
    ]);
  });

  it('captures landscape and rotates back to portrait', async () => {
    const { session, calls, state } = fakeSession();

    const capture = await captureScreen(
      session,
      { name: 'ok-layout', link: LINK },
      { ...off, orientation: true },
    );

    expect(capture.landscape?.orientation).toBe('landscape');
    expect(capture.landscape?.screen).toEqual({ width: 800, height: 400 });
    expect(capture.landscape?.fontScale).toBe(1);
    expect(text(capture.landscape?.screenshot)).toBe('f1-landscape-t0');
    expect(controlCalls(calls)).toEqual(['setOrientation landscape', 'setOrientation portrait']);
    expect(state.orientation).toBe('portrait');
  });

  it('keeps a landscape snapshot that stays portrait when the app refuses to rotate', async () => {
    const { session } = fakeSession({ refuseLandscape: true });

    const capture = await captureScreen(
      session,
      { name: 'orientation-lock' },
      { ...off, orientation: true },
    );

    expect(capture.landscape).toBeDefined();
    expect(capture.landscape?.orientation).toBe('portrait');
    expect(capture.landscape?.screen).toEqual({ width: 400, height: 800 });
  });

  it('runs every step in order on Android', async () => {
    const { session, calls } = fakeSession({
      tree: focusSequence(['a', 'b', 'a']),
      spoken: ['A, button'],
    });

    const capture = await captureScreen(
      session,
      { name: 'keyboard', link: LINK },
      {
        fontScales: [2],
        orientation: true,
        keyboard: true,
        maxTabStops: 10,
        audit: true,
        screenReaderStops: 40,
      },
    );

    expect(controlCalls(calls)).toEqual([
      'setFontScale 2',
      `openDeepLink ${LINK}`,
      'setFontScale 1',
      `openDeepLink ${LINK}`,
      'setOrientation landscape',
      'setOrientation portrait',
      `openDeepLink ${LINK}`,
      'pressTab',
      'pressTab',
      'pressTab',
      'readWithScreenReader 40',
    ]);
    expect(capture.keyboard?.cycled).toBe(true);
    expect(capture.spoken).toEqual(['A, button']);
    expect('platformAudit' in capture).toBe(false);
  });

  describe('keyboard walk (Android)', () => {
    it('reopens the link, then stops when focus returns to the first stop', async () => {
      const { session, calls } = fakeSession({ tree: focusSequence(['a', 'b', 'c', 'a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard', link: LINK },
        { ...off, keyboard: true, maxTabStops: 10 },
      );

      expect(controlCalls(calls)).toEqual([
        `openDeepLink ${LINK}`,
        'pressTab',
        'pressTab',
        'pressTab',
        'pressTab',
      ]);
      expect(capture.keyboard?.cycled).toBe(true);
      expect(capture.keyboard?.stops.map((s) => [s.index, s.node?.id])).toEqual([
        [1, 'a'],
        [2, 'b'],
        [3, 'c'],
      ]);
    });

    it('crops the focused node plus an 8pt margin from the current and the default screenshot', async () => {
      const { session } = fakeSession({ tree: focusSequence(['a', 'b', 'a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true },
      );

      // a: x 10, y 20, 30×40 → with margin x 2, y 12, 46×56 → at scale 2: x 4, y 24, 92×112.
      expect(vi.mocked(cropImage).mock.calls[0]?.[1]).toEqual({
        x: 4,
        y: 24,
        width: 92,
        height: 112,
      });
      const [first, second] = capture.keyboard?.stops ?? [];
      expect(text(first?.focusedCrop)).toBe('f1-portrait-t1@92x112');
      expect(text(first?.unfocusedCrop)).toBe('f1-portrait-t0@92x112');
      expect(text(second?.focusedCrop)).toBe('f1-portrait-t2@92x112');
      expect(text(second?.unfocusedCrop)).toBe('f1-portrait-t0@92x112');
    });

    it('records a node focused before the first Tab press as stop 0, without an unfocused crop', async () => {
      // Out of touch mode Android focuses "a" as the screen opens; Tab then moves to b, c, a.
      const focusedAt = ['a', 'b', 'c', 'a'];
      const tree = (state: Readonly<FakeState>): NativeNode =>
        node(
          '0',
          { role: 'none', focusable: false, actionable: false },
          ['a', 'b', 'c'].map((id, i) =>
            node(`0/${i}`, {
              id,
              focused: id === focusedAt[Math.min(state.tabs, focusedAt.length - 1)],
              bounds: { x: 10, y: 20 + i * 100, width: 30, height: 40 },
            }),
          ),
        );
      const { session, calls } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 10 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(3);
      expect(capture.keyboard?.cycled).toBe(true);
      expect(capture.keyboard?.stops.map((s) => [s.index, s.node?.id])).toEqual([
        [0, 'a'],
        [1, 'b'],
        [2, 'c'],
      ]);
      const [start, next] = capture.keyboard?.stops ?? [];
      expect(text(start?.focusedCrop)).toBe('f1-portrait-t0@92x112');
      expect(start?.unfocusedCrop).toBeUndefined();
      expect(next?.unfocusedCrop).toBeDefined();
    });

    it('counts focus that never leaves a pre-focused node as a trap, not a cycle', async () => {
      const tree = (): NativeNode =>
        node('0', { role: 'none', focusable: false, actionable: false }, [
          node('0/0', { id: 'a', focused: true }),
          node('0/1', { id: 'b' }),
        ]);
      const { session } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 3 },
      );

      expect(capture.keyboard?.cycled).toBe(false);
      expect(capture.keyboard?.stops.map((s) => [s.index, s.node?.id])).toEqual([
        [0, 'a'],
        [1, 'a'],
        [2, 'a'],
        [3, 'a'],
      ]);
    });

    it('ends the walk after STUCK_TAB_STOPS presses in a row on the same node', async () => {
      // "a" is the only control: focus stays on it.
      const { session, calls } = fakeSession({ tree: focusSequence(['a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 60 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(STUCK_TAB_STOPS);
      expect(capture.keyboard?.cycled).toBe(false);
      expect(capture.keyboard?.stops.map((s) => s.node?.id)).toEqual(
        Array.from({ length: STUCK_TAB_STOPS }, () => 'a'),
      );
    });

    it('counts a pre-focused stop 0 towards the stuck run', async () => {
      const tree = (): NativeNode =>
        node('0', { role: 'none', focusable: false, actionable: false }, [
          node('0/0', { id: 'a', focused: true }),
        ]);
      const { session, calls } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 60 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(STUCK_TAB_STOPS - 1);
      expect(capture.keyboard?.stops.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it('ends the walk after STUCK_TAB_STOPS presses in a row with nothing focused', async () => {
      const { session, calls } = fakeSession({ tree: focusSequence([]) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 60 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(STUCK_TAB_STOPS);
      expect(capture.keyboard?.stops.every((s) => s.node === undefined)).toBe(true);
    });

    it('keeps walking through list rows that share one id', async () => {
      // Eight rows with the same testID, then a button: Tab moves one row at a time.
      const ids = ['row', 'row', 'row', 'row', 'row', 'row', 'row', 'row', 'done'];
      const tree = (state: Readonly<FakeState>): NativeNode =>
        node(
          '0',
          { role: 'none', focusable: false, actionable: false },
          ids.map((id, i) =>
            node(`0/${i}`, {
              id,
              focused: state.tabs === (i + 1) % (ids.length + 1) && state.tabs > 0,
              bounds: { x: 10, y: 20 + i * 50, width: 30, height: 40 },
            }),
          ),
        );
      const { session } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 12 },
      );

      expect(capture.keyboard?.stops.map((s) => s.node?.path)).toContain('0/8');
      expect(capture.keyboard?.stops.length).toBeGreaterThan(STUCK_TAB_STOPS);
    });

    it('restarts the stuck count when focus moves', async () => {
      // a, a, b, b, b, b, b, b: six presses in a row on "b" end the walk after eight presses.
      const { session, calls } = fakeSession({
        tree: focusSequence(['a', 'a', 'b', 'b', 'b', 'b', 'b', 'b', 'c']),
      });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 60 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(8);
      expect(capture.keyboard?.stops.map((s) => s.node?.id)).toEqual([
        'a',
        'a',
        'b',
        'b',
        'b',
        'b',
        'b',
        'b',
      ]);
    });

    it('stops at maxTabStops when focus never returns', async () => {
      const { session, calls } = fakeSession({ tree: focusSequence(['a', 'b', 'c', 'd']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 3 },
      );

      expect(calls.filter((c) => c === 'pressTab')).toHaveLength(3);
      expect(capture.keyboard?.cycled).toBe(false);
      expect(capture.keyboard?.stops.map((s) => s.node?.id)).toEqual(['a', 'b', 'c']);
      expect(capture.keyboard?.truncated).toBe(true);
    });

    it('does not set truncated when the walk cycles or gets stuck', async () => {
      const cycle = fakeSession({ tree: focusSequence(['a', 'b', 'a']) });
      const cycled = await captureScreen(
        cycle.session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 10 },
      );
      expect(cycled.keyboard?.cycled).toBe(true);
      expect(cycled.keyboard).not.toHaveProperty('truncated');

      const stuck = fakeSession({ tree: focusSequence(['a']) });
      const stuckWalk = await captureScreen(
        stuck.session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 60 },
      );
      expect(stuckWalk.keyboard).not.toHaveProperty('truncated');
    });

    it('does not set truncated when the last allowed press is the one that gets stuck', async () => {
      const { session } = fakeSession({ tree: focusSequence(['a']) });
      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: STUCK_TAB_STOPS },
      );
      expect(capture.keyboard).not.toHaveProperty('truncated');
    });

    it('records stops without a node or crops when nothing has keyboard focus', async () => {
      const { session } = fakeSession({ tree: focusSequence([]) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 3 },
      );

      expect(capture.keyboard).toEqual({
        stops: [{ index: 1 }, { index: 2 }, { index: 3 }],
        cycled: false,
        truncated: true,
      });
      expect(cropImage).not.toHaveBeenCalled();
    });

    it('treats focus leaving to nothing and coming back as a cycle', async () => {
      const { session } = fakeSession({ tree: focusSequence([undefined, 'a', undefined, 'a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 10 },
      );

      expect(capture.keyboard?.cycled).toBe(true);
      expect(capture.keyboard?.stops.map((s) => [s.index, s.node?.id])).toEqual([
        [1, undefined],
        [2, 'a'],
        [3, undefined],
      ]);
    });

    it('does not call focus stuck on the first stop a cycle (a keyboard trap)', async () => {
      const { session } = fakeSession({ tree: focusSequence(['a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 5 },
      );

      expect(capture.keyboard?.cycled).toBe(false);
      expect(capture.keyboard?.stops.map((s) => s.node?.id)).toEqual(['a', 'a', 'a', 'a', 'a']);
    });

    it('matches the first stop by id when its path changed', async () => {
      const tree = (state: Readonly<FakeState>): NativeNode => {
        const focused = ['', 'a', 'b', 'a'][state.tabs] ?? '';
        // After the third press the list re-rendered: "a" moved from 0/0 to 0/2.
        const order = state.tabs >= 3 ? ['x', 'b', 'a'] : ['a', 'b', 'x'];
        return node(
          '0',
          { role: 'none' },
          order.map((id, i) => node(`0/${i}`, { id, focused: id === focused })),
        );
      };
      const { session } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 10 },
      );

      expect(capture.keyboard?.cycled).toBe(true);
      expect(capture.keyboard?.stops.map((s) => s.node?.path)).toEqual(['0/0', '0/1']);
    });

    it('matches the first stop by path when nodes have no id', async () => {
      const tree = (state: Readonly<FakeState>): NativeNode => {
        const focused = ['', '0/0', '0/1', '0/0'][state.tabs] ?? '';
        return node(
          '0',
          { role: 'none' },
          ['0/0', '0/1'].map((path) => node(path, { focused: path === focused })),
        );
      };
      const { session } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 10 },
      );

      expect(capture.keyboard?.cycled).toBe(true);
      expect(capture.keyboard?.stops).toHaveLength(2);
    });

    it('picks the deepest focused node', async () => {
      const tree = (state: Readonly<FakeState>): NativeNode =>
        node('0', { role: 'none', focused: state.tabs > 0 }, [
          node('0/0', { id: 'row', focused: state.tabs > 0 }, [
            node('0/0/0', { id: 'inner', focused: state.tabs > 0 }),
          ]),
          node('0/1', { id: 'sibling' }),
        ]);
      const { session } = fakeSession({ tree });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 1 },
      );

      expect(capture.keyboard?.stops[0]?.node?.id).toBe('inner');
    });

    it('leaves out crops when the focused node is off the screenshot', async () => {
      vi.mocked(cropImage).mockReturnValueOnce({ width: 0, height: 0, data: new Uint8Array() });
      const { session } = fakeSession({ tree: focusSequence(['a', 'b']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 2 },
      );

      const [first, second] = capture.keyboard?.stops ?? [];
      expect(first?.node?.id).toBe('a');
      expect(first?.focusedCrop).toBeUndefined();
      expect(first?.unfocusedCrop).toBeUndefined();
      expect(second?.focusedCrop).toBeDefined();
      expect(second?.unfocusedCrop).toBeDefined();
    });

    it('records no stops when maxTabStops is 0', async () => {
      const { session, calls } = fakeSession({ tree: focusSequence(['a']) });

      const capture = await captureScreen(
        session,
        { name: 'keyboard' },
        { ...off, keyboard: true, maxTabStops: 0 },
      );

      expect(capture.keyboard).toEqual({ stops: [], cycled: false });
      expect(calls).not.toContain('pressTab');
    });
  });

  describe('platform differences', () => {
    const audit: PlatformAuditIssue[] = [
      { type: 'contrast', description: 'Contrast failed', label: 'Terms apply' },
    ];

    it('iOS skips the keyboard walk and screen reader, and runs the audit', async () => {
      const { session, calls } = fakeSession({ platform: 'ios', audit, spoken: ['x'] });

      const capture = await captureScreen(
        session,
        { name: 'contrast' },
        { ...off, keyboard: true, audit: true, screenReaderStops: 40 },
      );

      expect(capture.platformAudit).toEqual(audit);
      expect('keyboard' in capture).toBe(false);
      expect('spoken' in capture).toBe(false);
      expect(controlCalls(calls)).toEqual(['accessibilityAudit']);
      expect(parseAndroidSource).not.toHaveBeenCalled();
    });

    it('iOS records an empty audit as an empty list', async () => {
      const { session } = fakeSession({ platform: 'ios', audit: [] });

      const capture = await captureScreen(session, { name: 'ok-layout' }, { ...off, audit: true });

      expect(capture.platformAudit).toEqual([]);
    });

    it('iOS does not run the audit unless asked', async () => {
      const { session, calls } = fakeSession({ platform: 'ios', audit });

      const capture = await captureScreen(session, { name: 'contrast' }, off);

      expect('platformAudit' in capture).toBe(false);
      expect(calls).not.toContain('accessibilityAudit');
    });

    it('Android skips the audit', async () => {
      const { session, calls } = fakeSession({ audit });

      const capture = await captureScreen(session, { name: 'contrast' }, { ...off, audit: true });

      expect('platformAudit' in capture).toBe(false);
      expect(calls).not.toContain('accessibilityAudit');
    });

    it('Android reads with the screen reader only when stops > 0', async () => {
      const spoken = ['Cart, button', 'Unlabeled, button'];
      const on = fakeSession({ spoken });
      const capture = await captureScreen(
        on.session,
        { name: 'missing-label' },
        { ...off, screenReaderStops: 40 },
      );
      expect(capture.spoken).toEqual(spoken);
      expect(on.calls).toContain('readWithScreenReader 40');

      const offFake = fakeSession({ spoken });
      const without = await captureScreen(offFake.session, { name: 'missing-label' }, off);
      expect('spoken' in without).toBe(false);
      expect(offFake.calls.some((c) => c.startsWith('readWithScreenReader'))).toBe(false);
    });
  });

  describe('restoring the device when a step fails', () => {
    it('restores the text size and propagates the error', async () => {
      const { session, calls, state } = fakeSession({
        fail: (call, s) => call === 'screenshot' && s.fontScale === 2,
      });

      await expect(
        captureScreen(session, { name: 'text-scaling', link: LINK }, { ...off, fontScales: [2] }),
      ).rejects.toThrow('screenshot failed');

      expect(state.fontScale).toBe(1);
      expect(controlCalls(calls)).toEqual([
        'setFontScale 2',
        `openDeepLink ${LINK}`,
        'setFontScale 1',
        `openDeepLink ${LINK}`,
      ]);
    });

    it('restores the text size even when changing it failed', async () => {
      const { session, calls } = fakeSession({ fail: (call) => call === 'setFontScale 2' });

      await expect(
        captureScreen(session, { name: 'text-scaling' }, { ...off, fontScales: [2] }),
      ).rejects.toThrow('setFontScale 2 failed');

      expect(controlCalls(calls)).toEqual(['setFontScale 2', 'setFontScale 1']);
    });

    it('rotates back to portrait and propagates the error', async () => {
      const { session, calls, state } = fakeSession({
        fail: (call, s) => call === 'source' && s.orientation === 'landscape',
      });

      await expect(
        captureScreen(session, { name: 'ok-layout' }, { ...off, orientation: true }),
      ).rejects.toThrow('source failed');

      expect(state.orientation).toBe('portrait');
      expect(controlCalls(calls)).toEqual(['setOrientation landscape', 'setOrientation portrait']);
    });

    it('keeps the original error when restoring also fails', async () => {
      const { session, state } = fakeSession({
        fail: (call, s) =>
          (call === 'source' && s.orientation === 'landscape') ||
          call === 'setOrientation portrait',
      });

      await expect(
        captureScreen(session, { name: 'ok-layout' }, { ...off, orientation: true }),
      ).rejects.toThrow('source failed');

      expect(state.orientation).toBe('landscape');
    });

    it('propagates an error from the restore itself', async () => {
      const { session, calls } = fakeSession({ fail: (call) => call === 'setFontScale 1' });

      await expect(
        captureScreen(session, { name: 'text-scaling' }, { ...off, fontScales: [2] }),
      ).rejects.toThrow('setFontScale 1 failed');

      // Restored once: the failed restore is not retried.
      expect(calls.filter((c) => c === 'setFontScale 1')).toHaveLength(1);
    });

    it('propagates a keyboard walk error after text size and orientation were restored', async () => {
      const { session, calls, state } = fakeSession({ fail: (call) => call === 'pressTab' });

      await expect(
        captureScreen(
          session,
          { name: 'keyboard' },
          { ...off, fontScales: [2], orientation: true, keyboard: true },
        ),
      ).rejects.toThrow('pressTab failed');

      expect(state).toMatchObject({ fontScale: 1, orientation: 'portrait' });
      expect(calls.filter((c) => c.startsWith('setFontScale'))).toEqual([
        'setFontScale 2',
        'setFontScale 1',
      ]);
      expect(calls.filter((c) => c.startsWith('setOrientation'))).toEqual([
        'setOrientation landscape',
        'setOrientation portrait',
      ]);
    });
  });
});
