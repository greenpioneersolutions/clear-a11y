import { resolveConfig } from '@clear-a11y/core';
import type {
  NativeNode,
  NativePassInput,
  NativeSnapshot,
  ScreenCapture,
  ScreenContext,
} from '@clear-a11y/device';

/**
 * Test builders for native checks (shared by the structure rule tests; the visual and keyboard
 * rule tests keep their own helpers next to this file). Everything is plain data: no device.
 */

export const noop = (): void => undefined;

/**
 * A native node. Defaults: a visible, enabled, non-accessible Android view at 0,0 sized 48x48,
 * with no role, label or text. `overrides` wins over the defaults.
 */
export function node(
  path: string,
  overrides: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode {
  return {
    path,
    type: 'android.view.View',
    role: 'none',
    label: '',
    text: '',
    bounds: { x: 0, y: 0, width: 48, height: 48 },
    accessible: false,
    actionable: false,
    focusable: false,
    focused: false,
    enabled: true,
    visible: true,
    attributes: {},
    children,
    ...overrides,
  };
}

/** A portrait, default-text-size snapshot of `root` on a 400x800pt Android screen. */
export function snapshot(
  root: NativeNode,
  overrides: Partial<NativeSnapshot> = {},
): NativeSnapshot {
  return {
    platform: 'android',
    root,
    screen: { width: 400, height: 800 },
    scale: 2,
    orientation: 'portrait',
    fontScale: 1,
    ...overrides,
  };
}

export interface TestContext extends ScreenContext {
  /** Every pass the checks recorded, in order. */
  passes: NativePassInput[];
  /** Every warning logged, in order. */
  warnings: string[];
}

/**
 * A screen context around a capture. The capture's platform follows its default snapshot unless
 * `capture.platform` is given. Passes and warnings are collected on the returned object.
 */
export function context(capture: Partial<ScreenCapture> = {}): TestContext {
  const defaultSnapshot = capture.default ?? snapshot(node('0'));
  const passes: NativePassInput[] = [];
  const warnings: string[] = [];
  return {
    capture: {
      platform: capture.platform ?? defaultSnapshot.platform,
      appId: 'org.example.app',
      screen: 'home',
      url: 'app://org.example.app/home',
      device: 'Pixel 8 (Android 15)',
      fontScaled: [],
      ...capture,
      default: defaultSnapshot,
    },
    state: 'default',
    config: resolveConfig({}),
    log: { debug: noop, info: noop, warn: (m) => warnings.push(m), error: noop },
    artifacts: { save: async (name: string) => `${name}.png` },
    recordPass: (pass) => passes.push(pass),
    passes,
    warnings,
  };
}

/** A context for one screen whose default snapshot has `root` (Android unless `platform` is given). */
export function screenOf(
  root: NativeNode,
  platform: NativeSnapshot['platform'] = 'android',
): TestContext {
  return context({ default: snapshot(root, { platform }) });
}
