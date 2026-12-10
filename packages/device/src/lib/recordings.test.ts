import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  KeyboardStop,
  NativeNode,
  NativeSnapshot,
  Platform,
  ScreenCapture,
} from '../types.js';
import { loadCapture, loadCaptures, saveCapture } from './recordings.js';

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
  bounds: { x: 1, y: 2, width: 48, height: 48 },
  accessible: true,
  actionable: true,
  focusable: true,
  focused: false,
  enabled: true,
  visible: true,
  attributes: { 'content-desc': '' },
  children,
  ...over,
});

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

const snapshot = (over: Partial<NativeSnapshot> = {}): NativeSnapshot => ({
  platform: 'android',
  root: node('0', { type: 'hierarchy', role: 'window' }, [
    node('0/0', { id: 'cart_button', value: 'v', checked: true, hint: 'h' }),
    node('0/1', { label: 'Tom & "Jerry" é', text: 'Tom' }),
  ]),
  screen: { width: 411.4, height: 914.3 },
  scale: 2.625,
  orientation: 'portrait',
  fontScale: 1,
  ...over,
});

const capture = (over: Partial<ScreenCapture> = {}): ScreenCapture => ({
  platform: 'android',
  appId: 'org.cleara11y.fixture',
  screen: 'missing-label',
  url: 'app://org.cleara11y.fixture/missing-label',
  device: 'Pixel 8 (Android 15)',
  default: snapshot({ screenshot: bytes(137, 80, 78, 71, 0, 255) }),
  fontScaled: [snapshot({ fontScale: 2, screenshot: bytes(1, 2, 3) })],
  ...over,
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'clear-a11y-recordings-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('saveCapture / loadCapture', () => {
  it('round-trips trees, screenshots, keyboard crops, audit and spoken text', async () => {
    const stop1: KeyboardStop = {
      index: 1,
      node: node('0/0', { id: 'cart_button', focused: true }, [node('0/0/0')]),
      focusedCrop: bytes(9, 9, 9),
      unfocusedCrop: bytes(8, 8),
    };
    const stop2: KeyboardStop = { index: 2 };
    const original = capture({
      landscape: snapshot({
        orientation: 'landscape',
        screen: { width: 914.3, height: 411.4 },
        screenshot: bytes(4, 5),
      }),
      keyboard: { cycled: true, stops: [stop1, stop2] },
      platformAudit: [
        {
          type: 'contrast',
          description: 'Low contrast',
          label: 'Terms',
          bounds: { x: 0, y: 0, width: 5, height: 5 },
        },
        { type: 'trait', description: 'No trait' },
      ],
      spoken: ['Cart, button', 'Terms apply'],
    });
    const dir = join(root, 'out', 'nested');
    await saveCapture(dir, original);
    const loaded = await loadCapture(dir);

    expect(loaded.default.root).toEqual(original.default.root);
    expect(loaded.default.screenshot).toEqual(original.default.screenshot);
    expect(loaded.default.screenshot).toBeInstanceOf(Uint8Array);
    expect(loaded.fontScaled).toHaveLength(1);
    expect(loaded.fontScaled[0].fontScale).toBe(2);
    expect(loaded.fontScaled[0].screenshot).toEqual(bytes(1, 2, 3));
    expect(loaded.landscape?.orientation).toBe('landscape');
    expect(loaded.landscape?.screen).toEqual({ width: 914.3, height: 411.4 });
    expect(loaded.landscape?.screenshot).toEqual(bytes(4, 5));
    expect(loaded.keyboard?.cycled).toBe(true);
    expect(loaded.keyboard?.stops).toHaveLength(2);
    // Keyboard stop nodes are stored without children.
    expect(loaded.keyboard?.stops[0].node).toEqual({ ...stop1.node, children: [] });
    expect(loaded.keyboard?.stops[0].focusedCrop).toEqual(bytes(9, 9, 9));
    expect(loaded.keyboard?.stops[0].unfocusedCrop).toEqual(bytes(8, 8));
    expect(loaded.keyboard?.stops[1].node).toBeUndefined();
    expect(loaded.keyboard?.stops[1].focusedCrop).toBeUndefined();
    expect(loaded.platformAudit).toEqual(original.platformAudit);
    expect(loaded.spoken).toEqual(['Cart, button', 'Terms apply']);
    expect(loaded.platform).toBe('android');
    expect(loaded.default.platform).toBe('android');
    expect(loaded.url).toBe(original.url);
    expect(loaded.device).toBe(original.device);
  });

  it('writes plain file names and a versioned capture.json', async () => {
    await saveCapture(root, capture());
    const names = (await readdir(root)).sort();
    expect(names).toEqual([
      'capture.json',
      'default.json',
      'default.png',
      'font-200.json',
      'font-200.png',
    ]);
    const file = JSON.parse(await readFile(join(root, 'capture.json'), 'utf8')) as {
      version: number;
      snapshots: { kind: string; tree: string; screenshot?: string }[];
    };
    expect(file.version).toBe(1);
    expect(file.snapshots.map((s) => [s.kind, s.tree, s.screenshot])).toEqual([
      ['default', 'default.json', 'default.png'],
      ['font', 'font-200.json', 'font-200.png'],
    ]);
  });

  it('keeps distinct files for font scales that round to the same name', async () => {
    const original = capture({
      fontScaled: [
        snapshot({ fontScale: 1.5, screenshot: bytes(1) }),
        snapshot({ fontScale: 1.5, screenshot: bytes(2) }),
      ],
    });
    await saveCapture(root, original);
    const loaded = await loadCapture(root);
    expect(loaded.fontScaled.map((s) => s.screenshot)).toEqual([bytes(1), bytes(2)]);
  });

  it('works without optional parts or screenshots', async () => {
    await saveCapture(root, capture({ default: snapshot(), fontScaled: [] }));
    const loaded = await loadCapture(root);
    expect(loaded.default.screenshot).toBeUndefined();
    expect(loaded.fontScaled).toEqual([]);
    expect(loaded.landscape).toBeUndefined();
    expect(loaded.keyboard).toBeUndefined();
    expect(loaded.platformAudit).toBeUndefined();
    expect(loaded.spoken).toBeUndefined();
  });

  const edit = async (change: (file: Record<string, unknown>) => void): Promise<void> => {
    await saveCapture(root, capture());
    const path = join(root, 'capture.json');
    const file = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    change(file);
    await writeFile(path, JSON.stringify(file));
  };
  type Entry = { tree: string; screenshot: string };
  const entries = (file: Record<string, unknown>): Entry[] => file['snapshots'] as Entry[];

  it('rejects a file name that leaves the folder', async () => {
    await mkdir(join(root, 'inner'));
    await writeFile(join(root, 'secret.json'), '{}');
    await saveCapture(join(root, 'inner'), capture());
    const path = join(root, 'inner', 'capture.json');
    const file = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    entries(file)[0].tree = '../secret.json';
    await writeFile(path, JSON.stringify(file));
    await expect(loadCapture(join(root, 'inner'))).rejects.toThrow(/invalid/);
  });

  it.each([
    'sub/default.json',
    'Default.json',
    'default.json.png',
    '..',
    'a b.json',
    '/etc/passwd',
    'default.png',
  ])('rejects the tree file name %s', async (name) => {
    await edit((file) => {
      entries(file)[0].tree = name;
    });
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
  });

  it('rejects a screenshot name with a folder or the wrong extension', async () => {
    await edit((file) => {
      entries(file)[0].screenshot = 'x/../default.png';
    });
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
    await edit((file) => {
      entries(file)[0].screenshot = 'default.json';
    });
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
  });

  it('round-trips a truncated keyboard walk, and leaves an uncut walk without the flag', async () => {
    const walk = { cycled: false, stops: [{ index: 1 }] };
    await saveCapture(root, capture({ keyboard: { ...walk, truncated: true } }));
    const file = JSON.parse(await readFile(join(root, 'capture.json'), 'utf8')) as {
      keyboard: { truncated?: boolean };
    };
    expect(file.keyboard.truncated).toBe(true);
    expect((await loadCapture(root)).keyboard).toEqual({ ...walk, truncated: true });

    await saveCapture(root, capture({ keyboard: walk }));
    const loaded = await loadCapture(root);
    expect(loaded.keyboard).toEqual(walk);
    expect(loaded.keyboard).not.toHaveProperty('truncated');
  });

  it('loads a v1 keyboard walk saved without truncated, and rejects truncated: false', async () => {
    await edit((file) => {
      file['keyboard'] = { cycled: true, stops: [{ index: 0 }] };
    });
    expect((await loadCapture(root)).keyboard).toEqual({ cycled: true, stops: [{ index: 0 }] });
    await edit((file) => {
      file['keyboard'] = { cycled: false, truncated: false, stops: [] };
    });
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
  });

  it('rejects a keyboard crop name that leaves the folder', async () => {
    await saveCapture(
      root,
      capture({ keyboard: { cycled: false, stops: [{ index: 1, focusedCrop: bytes(1) }] } }),
    );
    const path = join(root, 'capture.json');
    const file = JSON.parse(await readFile(path, 'utf8')) as {
      keyboard: { stops: { focusedCrop: string }[] };
    };
    file.keyboard.stops[0].focusedCrop = '../kb.png';
    await writeFile(path, JSON.stringify(file));
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
  });

  it('rejects an unknown version', async () => {
    await edit((file) => {
      file['version'] = 2;
    });
    await expect(loadCapture(root)).rejects.toThrow(/invalid/);
  });

  it('rejects a capture with no default snapshot or two landscapes', async () => {
    await edit((file) => {
      file['snapshots'] = entries(file).slice(1);
    });
    await expect(loadCapture(root)).rejects.toThrow(/exactly one "default"/);
    await saveCapture(root, capture({ landscape: snapshot({ orientation: 'landscape' }) }));
    const path = join(root, 'capture.json');
    const file = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    const list = entries(file);
    list.push(list[list.length - 1]);
    await writeFile(path, JSON.stringify(file));
    await expect(loadCapture(root)).rejects.toThrow(/more than one "landscape"/);
  });

  it('rejects a tree that is not a valid node', async () => {
    await saveCapture(root, capture());
    await writeFile(join(root, 'default.json'), JSON.stringify({ path: '0', role: 'banana' }));
    await expect(loadCapture(root)).rejects.toThrow(/default\.json.*invalid/);
  });

  it('rejects a tree that is not JSON', async () => {
    await saveCapture(root, capture());
    await writeFile(join(root, 'default.json'), '<hierarchy/>');
    await expect(loadCapture(root)).rejects.toThrow(/not valid JSON/);
  });

  it('reports a missing referenced file and a missing capture.json', async () => {
    await saveCapture(root, capture());
    await rm(join(root, 'default.png'));
    await expect(loadCapture(root)).rejects.toThrow(/missing default\.png/);
    await expect(loadCapture(join(root, 'nowhere'))).rejects.toThrow(/missing capture\.json/);
  });

  it('rejects capture.json that is not JSON', async () => {
    await writeFile(join(root, 'capture.json'), '{nope');
    await expect(loadCapture(root)).rejects.toThrow(/not valid JSON/);
  });
});

describe('loadCaptures', () => {
  const put = async (platform: Platform, screen: string): Promise<void> => {
    await saveCapture(
      join(root, platform, screen),
      capture({
        platform,
        screen,
        default: snapshot({ platform }),
        fontScaled: [],
      }),
    );
  };

  it('returns captures sorted by platform then screen', async () => {
    await put('ios', 'b-screen');
    await put('android', 'z-screen');
    await put('android', 'a-screen');
    await put('ios', 'a-screen');
    const all = await loadCaptures(root);
    expect(all.map((c) => `${c.platform}/${c.screen}`)).toEqual([
      'android/a-screen',
      'android/z-screen',
      'ios/a-screen',
      'ios/b-screen',
    ]);
  });

  it('filters by platform', async () => {
    await put('ios', 'a');
    await put('android', 'a');
    await put('android', 'b');
    expect((await loadCaptures(root, 'ios')).map((c) => c.screen)).toEqual(['a']);
    expect((await loadCaptures(root, 'android')).map((c) => c.screen)).toEqual(['a', 'b']);
  });

  it('ignores other folders and screen folders without a capture.json', async () => {
    await put('android', 'a');
    await mkdir(join(root, 'android', 'empty'), { recursive: true });
    await mkdir(join(root, 'web', 'x'), { recursive: true });
    await writeFile(join(root, 'android', 'notes.txt'), 'hi');
    expect((await loadCaptures(root)).map((c) => c.screen)).toEqual(['a']);
  });

  it('returns [] for a missing root or a missing platform folder', async () => {
    expect(await loadCaptures(join(root, 'does-not-exist'))).toEqual([]);
    expect(await loadCaptures(root, 'ios')).toEqual([]);
  });

  it('propagates an invalid recording instead of skipping it', async () => {
    await put('android', 'a');
    await writeFile(join(root, 'android', 'a', 'capture.json'), '{}');
    await expect(loadCaptures(root)).rejects.toThrow(/invalid/);
  });
});
