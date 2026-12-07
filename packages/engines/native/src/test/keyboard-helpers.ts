import { resolveConfig, type Rect } from '@clear-a11y/core';
import type {
  KeyboardStop,
  KeyboardWalk,
  NativeNode,
  Platform,
  PlatformAuditIssue,
  ScreenContext,
} from '@clear-a11y/device';

/** Test helpers for the keyboard and platform-audit rules: plain data, no device. */

const noop = (): void => undefined;

export const rect = (x: number, y: number, width = 100, height = 40): Rect => ({
  x,
  y,
  width,
  height,
});

/** A node with safe defaults: a visible, enabled, non-interactive view. */
export function node(path: string, over: Partial<NativeNode> = {}): NativeNode {
  return {
    path,
    type: 'android.view.View',
    role: 'none',
    label: '',
    text: '',
    bounds: rect(0, 0),
    accessible: false,
    actionable: false,
    focusable: false,
    focused: false,
    enabled: true,
    visible: true,
    attributes: {},
    children: [],
    ...over,
  };
}

/** A labeled, keyboard-focusable button. */
export function button(path: string, id: string, bounds: Rect, label = id): NativeNode {
  return node(path, {
    type: 'android.widget.Button',
    role: 'button',
    label,
    text: label,
    id,
    bounds,
    accessible: true,
    actionable: true,
    focusable: true,
  });
}

/** The screen root holding `children` (paths are the caller's job). */
export function screenRoot(children: NativeNode[]): NativeNode {
  return node('0', {
    type: 'android.widget.FrameLayout',
    bounds: { x: 0, y: 0, width: 400, height: 800 },
    children,
  });
}

/** One keyboard stop on `n` (a copy marked focused), with optional crops. */
export function stop(
  index: number,
  n?: NativeNode,
  crops: { focused?: Uint8Array; unfocused?: Uint8Array } = {},
): KeyboardStop {
  return {
    index,
    ...(n ? { node: { ...n, focused: true } } : {}),
    ...(crops.focused ? { focusedCrop: crops.focused } : {}),
    ...(crops.unfocused ? { unfocusedCrop: crops.unfocused } : {}),
  };
}

/** A walk visiting `nodes` in order (undefined = nothing focused after that press). */
export function walkOf(nodes: (NativeNode | undefined)[], cycled: boolean): KeyboardWalk {
  return { stops: nodes.map((n, i) => stop(i + 1, n)), cycled };
}

export interface TestContext {
  ctx: ScreenContext;
  debug: string[];
  saved: { name: string; ext?: string }[];
}

/** A screen context on the fixture app's keyboard screen. */
export function keyboardContext(
  root: NativeNode,
  extra: {
    keyboard?: KeyboardWalk;
    platformAudit?: PlatformAuditIssue[];
    platform?: Platform;
  } = {},
): TestContext {
  const debug: string[] = [];
  const saved: { name: string; ext?: string }[] = [];
  const platform = extra.platform ?? 'android';
  const ctx: ScreenContext = {
    capture: {
      platform,
      appId: 'org.cleara11y.fixture',
      screen: 'keyboard',
      url: 'app://org.cleara11y.fixture/keyboard',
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
      ...(extra.keyboard ? { keyboard: extra.keyboard } : {}),
      ...(extra.platformAudit ? { platformAudit: extra.platformAudit } : {}),
    },
    state: 'default',
    config: resolveConfig({}),
    log: { debug: (m) => debug.push(m), info: noop, warn: noop, error: noop },
    artifacts: {
      save: async (name, _data, ext) => {
        saved.push({ name, ...(ext ? { ext } : {}) });
        return `evidence/${name}.${ext ?? 'png'}`;
      },
    },
  };
  return { ctx, debug, saved };
}
