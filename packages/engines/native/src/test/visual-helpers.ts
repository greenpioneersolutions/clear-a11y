import { resolveConfig, type Rect } from '@clear-a11y/core';
import type {
  NativeNode,
  NativePassInput,
  NativeSnapshot,
  Rgb,
  RgbaImage,
  ScreenCapture,
  ScreenContext,
} from '@clear-a11y/device';

/** Test builders for the visual rules (Task 10). Data only: no device, no pixels decoded. */

const noop = (): void => undefined;

export const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A plain, visible, enabled node that is not accessible or actionable. */
export function node(
  path: string,
  over: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode {
  return {
    path,
    type: 'android.view.ViewGroup',
    role: 'none',
    label: '',
    text: '',
    bounds: rect(0, 0, 10, 10),
    accessible: false,
    actionable: false,
    focusable: false,
    focused: false,
    enabled: true,
    visible: true,
    attributes: {},
    children,
    ...over,
  };
}

/** An accessible, actionable button. */
export function button(path: string, bounds: Rect, over: Partial<NativeNode> = {}): NativeNode {
  return node(path, {
    type: 'android.widget.Button',
    role: 'button',
    label: 'Button',
    accessible: true,
    actionable: true,
    focusable: true,
    bounds,
    ...over,
  });
}

/** A static text node drawing `value`. */
export function text(
  path: string,
  value: string,
  bounds: Rect,
  over: Partial<NativeNode> = {},
  children: NativeNode[] = [],
): NativeNode {
  return node(
    path,
    {
      type: 'android.widget.TextView',
      role: 'text',
      label: value,
      text: value,
      accessible: true,
      bounds,
      ...over,
    },
    children,
  );
}

/** The screen's root: a 400 × 800 pt container (override the bounds for other screens). */
export function root(children: NativeNode[], over: Partial<NativeNode> = {}): NativeNode {
  return node(
    '0',
    { type: 'android.widget.FrameLayout', bounds: rect(0, 0, 400, 800), ...over },
    children,
  );
}

/** A portrait, default-text-size snapshot of a 400 × 800 pt Android screen at scale 2. */
export function snapshot(tree: NativeNode, over: Partial<NativeSnapshot> = {}): NativeSnapshot {
  return {
    platform: 'android',
    root: tree,
    screen: { width: 400, height: 800 },
    scale: 2,
    orientation: 'portrait',
    fontScale: 1,
    ...over,
  };
}

export interface VisualTestContext {
  ctx: ScreenContext;
  /** Passes the checks recorded through `ctx.recordPass`. */
  passes: NativePassInput[];
  /** Messages logged through `ctx.log.warn`. */
  warnings: string[];
}

/** A screen context for the capture; `default` is required, the rest has test defaults. */
export function context(
  capture: Partial<ScreenCapture> & Pick<ScreenCapture, 'default'>,
): VisualTestContext {
  const passes: NativePassInput[] = [];
  const warnings: string[] = [];
  const ctx: ScreenContext = {
    capture: {
      platform: 'android',
      appId: 'org.example',
      screen: 'home',
      url: 'app://org.example/home',
      device: 'Pixel 8',
      fontScaled: [],
      ...capture,
    },
    state: 'default',
    config: resolveConfig({}),
    log: {
      debug: noop,
      info: noop,
      warn: (message: string): void => {
        warnings.push(message);
      },
      error: noop,
    },
    artifacts: { save: async () => 'x.png' },
    recordPass: (pass: NativePassInput): void => {
      passes.push(pass);
    },
  };
  return { ctx, passes, warnings };
}

/** An RGBA image filled with one color. */
export function solidImage(width: number, height: number, rgb: Rgb): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

/** Paints `area` (pixels) of `image` with one color, in place. */
export function fillRect(image: RgbaImage, area: Rect, rgb: Rgb): void {
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const i = (y * image.width + x) * 4;
      image.data[i] = rgb[0];
      image.data[i + 1] = rgb[1];
      image.data[i + 2] = rgb[2];
      image.data[i + 3] = 255;
    }
  }
}
