import { resolveConfig } from '@clear-a11y/core';
import type { NativeNode, ScreenContext } from '@clear-a11y/device';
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
