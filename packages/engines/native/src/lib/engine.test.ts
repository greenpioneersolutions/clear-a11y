import { resolveConfig } from '@clear-a11y/core';
import type { KeyboardWalk, NativeNode, ScreenContext } from '@clear-a11y/device';
import { keyboardRules } from '../rules/keyboard.js';
import { createNativeEngine, ENGINE_NAME } from './engine.js';

const noop = (): void => undefined;

const root: NativeNode = {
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
  children: [],
};

const warnings: string[] = [];
const ctx: ScreenContext = {
  capture: {
    platform: 'android',
    appId: 'org.example',
    screen: 'home',
    url: 'app://org.example/home',
    device: 'Pixel 8',
    default: {
      platform: 'android',
      root,
      screen: { width: 400, height: 800 },
      scale: 2,
      orientation: 'portrait',
      fontScale: 1,
    },
    fontScaled: [],
  },
  state: 'default',
  config: resolveConfig({}),
  log: { debug: noop, info: noop, warn: (m) => warnings.push(m), error: noop },
  artifacts: { save: async () => 'x.png' },
};

describe('keyboard walk cap', () => {
  const walkCtx = (keyboard: KeyboardWalk | undefined) => {
    const calls: [string, { ruleId?: string } | undefined][] = [];
    const withWalk: ScreenContext = {
      ...ctx,
      capture: { ...ctx.capture, ...(keyboard ? { keyboard } : {}) },
      reportIncomplete: (reason, options) => calls.push([reason, options]),
    };
    return { withWalk, calls };
  };

  it('reports cap once for each keyboard rule when the walk was truncated', async () => {
    const { withWalk, calls } = walkCtx({ stops: [], cycled: false, truncated: true });
    await createNativeEngine().run(withWalk);
    expect(calls).toEqual(keyboardRules.map((r) => ['cap', { ruleId: r.id }]));
    expect(calls.map((c) => c[1]?.ruleId)).toEqual([
      'native/keyboard-unreachable',
      'native/keyboard-trap',
      'native/focus-order',
      'native/focus-visible',
    ]);
  });

  it('reports native/keyboard-unreachable incomplete when the walk got stuck', async () => {
    const stuck: KeyboardWalk = {
      stops: [1, 2, 3].map((index) => ({ index, node: root })),
      cycled: false,
    };
    const { withWalk, calls } = walkCtx(stuck);
    await createNativeEngine().run(withWalk);
    expect(calls).toEqual([['incomplete', { ruleId: 'native/keyboard-unreachable' }]]);
  });

  it('reports only the cap, not the stuck gap, for a truncated walk with stops', async () => {
    const { withWalk, calls } = walkCtx({
      stops: [{ index: 1, node: root }],
      cycled: false,
      truncated: true,
    });
    await createNativeEngine().run(withWalk);
    expect(calls.every(([reason]) => reason === 'cap')).toBe(true);
  });

  it('reports nothing for a complete or missing walk', async () => {
    const cycled: KeyboardWalk = { stops: [{ index: 1, node: root }], cycled: true };
    for (const keyboard of [
      { stops: [], cycled: true },
      { stops: [], cycled: false },
      cycled,
      undefined,
    ]) {
      const { withWalk, calls } = walkCtx(keyboard);
      await createNativeEngine().run(withWalk);
      expect(calls).toEqual([]);
    }
  });
});

describe('createNativeEngine', () => {
  it('exposes the engine name', () => {
    expect(createNativeEngine().name).toBe(ENGINE_NAME);
  });

  it('keeps running other checks when one throws, and logs the failure', async () => {
    const engine = createNativeEngine([
      () => {
        throw new Error('boom');
      },
      () => [],
    ]);
    await expect(engine.run(ctx)).resolves.toEqual([]);
    expect(warnings.some((w) => w.includes('boom'))).toBe(true);
  });

  it('reports nothing on an empty screen', async () => {
    await expect(createNativeEngine().run(ctx)).resolves.toEqual([]);
  });
});
