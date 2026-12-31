import type { CDPSession, Page } from 'playwright';
import { capturedArea, type MaskRead, type ScreenshotArea } from './mask-pixels.js';

/**
 * The masked capture on a frozen page (ADR 0035, Amendment 5). Over the Chrome DevTools Protocol
 * (Chromium only; masked shots elsewhere are already refused):
 *
 * 1. the page's animation timeline is paused (`Animation.setPlaybackRate` 0), so no CSS animation
 *    or transition moves anything while the shot is taken, including one that our own layer
 *    starts (`html:has(...)` reacting to it);
 * 2. in an isolated world (`Page.createIsolatedWorld`: the page's scripts can't patch its
 *    `getBoundingClientRect` or DOM methods), every masked element is found and measured, and an
 *    opaque box of the mask colour is drawn over each, in one top-layer popover;
 * 3. the boxes are read again, the area is captured (`Page.captureScreenshot`, PNG, a clip of whole
 *    CSS pixels), and the boxes are read a third time;
 * 4. in a `finally`, the layer is removed and the playback rate is put back to 1.
 *
 * The caller compares the three reads (`compareMaskReads`) and checks the image (`checkMaskedImage`).
 * The page's scripts keep running: switching them off (`Emulation.setScriptExecutionDisabled`)
 * drops timers and animation-frame callbacks that come due meanwhile, for good, and breaks the
 * page afterwards.
 */

/** The attribute on the top-layer element that holds the mask boxes during a capture. */
export const MASK_LAYER_ATTRIBUTE = 'data-clear-a11y-mask-layer';

/** Most elements walked to find what to mask in one read; past it the shot is refused. */
export const SCREENSHOT_MASK_MAX_NODES = 200_000;

/** Time allowed for one frozen capture; past it the shot is refused and the page unfrozen. */
export const SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS = 10_000;

export interface FrozenCaptureRequest {
  /** The mask's mark (elements showing a value, closed shadow hosts, boxes over text). */
  attr: string;
  nonce: string;
  /** The mask colour (`#rgb` or `#rrggbb`). */
  color: string;
  /** Fields masked whole (`maskFieldSelector()`). */
  fieldSelector: string;
  /** Viewport coordinates, CSS px; the whole viewport without. */
  clip?: ScreenshotArea;
  scale: 'css' | 'device';
  maxBoxes: number;
  maxNodes: number;
  timeoutMs: number;
}

export interface FrozenCapture {
  png: Buffer;
  /** The captured part of the viewport, whole CSS pixels. */
  area: ScreenshotArea;
  /** Where the boxes were drawn, and the masked elements right before and after the capture. */
  drawn: MaskRead;
  before: MaskRead;
  after: MaskRead;
}

/** Takes one masked capture on a frozen page. Throws when it can't. */
export type FrozenCapturer = (page: Page, request: FrozenCaptureRequest) => Promise<FrozenCapture>;

interface LayerArgs {
  mode: 'draw' | 'read' | 'remove';
  attr: string;
  nonce: string;
  color: string;
  fieldSelector: string;
  layerAttr: string;
  maxBoxes: number;
  maxNodes: number;
}

type LayerResult =
  | { ok: true; rects: ([number, number, number, number] | null)[]; dpr: number }
  | { ok: false; reason: string };

/**
 * Runs in the isolated world. `draw` finds every masked element (fields matching
 * `fieldSelector`, through open shadow roots, and elements carrying the mark), measures each, and
 * draws a box of the mask colour over each one that has a box, in a manual popover shown in the
 * top layer (above modal dialogs and the page's own popovers). A hidden probe in the layer measures
 * the layer's own origin and zoom, so the boxes land where the elements are. `read` measures the
 * same elements again, refusing when the set of masked elements changed. `remove` takes the layer
 * away. Every style is set inline with `!important`; page CSS can still reach properties not set
 * here, and the image check catches that.
 */
function maskLayer(a: LayerArgs): LayerResult {
  type State = { els?: Element[]; layer?: HTMLElement };
  const g = globalThis as unknown as Record<string, State | undefined>;
  const key = `__clearA11yMask${a.nonce}`;
  const st: State = g[key] ?? {};
  g[key] = st;
  if (a.mode === 'remove') {
    const layer = st.layer;
    if (layer) {
      try {
        layer.hidePopover();
      } catch {
        // Not shown.
      }
      layer.remove();
    }
    delete g[key];
    return { ok: true, rects: [], dpr: 1 };
  }
  const collect = (): Element[] | null => {
    const found: Element[] = [];
    const stack: Element[] = [document.documentElement];
    let seen = 0;
    while (stack.length) {
      const el = stack.pop() as Element;
      if (++seen > a.maxNodes) return null;
      if (el === st.layer) continue;
      if (el.getAttribute(a.attr) === a.nonce || el.matches(a.fieldSelector)) found.push(el);
      if (el.shadowRoot) stack.push(...Array.from(el.shadowRoot.children));
      stack.push(...Array.from(el.children));
    }
    return found;
  };
  const rectOf = (el: Element): [number, number, number, number] | null => {
    if (!el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom];
  };
  const els = collect();
  if (!els) return { ok: false, reason: `the page has more than ${a.maxNodes} elements to check` };
  if (els.length > a.maxBoxes) {
    return { ok: false, reason: `the page has more than ${a.maxBoxes} masked boxes to check` };
  }
  if (a.mode === 'read') {
    const prev = st.els ?? [];
    if (els.length !== prev.length || els.some((e, i) => e !== prev[i])) {
      return { ok: false, reason: 'the masked elements changed while the shot was taken' };
    }
    return { ok: true, rects: prev.map(rectOf), dpr: window.devicePixelRatio };
  }
  st.els = els;
  const rects = els.map(rectOf);
  const important = (el: HTMLElement, styles: Record<string, string>) => {
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v, 'important');
  };
  const shared: Record<string, string> = {
    margin: '0px',
    padding: '0px',
    border: '0px none',
    'border-radius': '0px',
    'box-shadow': 'none',
    outline: 'none',
    opacity: '1',
    visibility: 'visible',
    transform: 'none',
    translate: 'none',
    rotate: 'none',
    scale: 'none',
    filter: 'none',
    'backdrop-filter': 'none',
    'clip-path': 'none',
    mask: 'none',
    '-webkit-mask': 'none',
    'mix-blend-mode': 'normal',
    'content-visibility': 'visible',
    contain: 'none',
    'pointer-events': 'none',
    // Our own boxes stay the mask colour in forced colors; page elements are never touched.
    'forced-color-adjust': 'none',
    'min-width': '0px',
    'min-height': '0px',
    'max-width': 'none',
    'max-height': 'none',
    zoom: '1',
    transition: 'none',
    animation: 'none',
  };
  const layer = document.createElement('div');
  layer.setAttribute(a.layerAttr, '');
  layer.setAttribute('popover', 'manual');
  important(layer, {
    ...shared,
    position: 'fixed',
    display: 'block',
    inset: 'auto',
    left: '0px',
    top: '0px',
    width: '0px',
    height: '0px',
    overflow: 'visible',
    background: 'transparent',
  });
  document.documentElement.appendChild(layer);
  st.layer = layer;
  try {
    layer.showPopover();
  } catch {
    return { ok: false, reason: 'the mask layer could not be shown' };
  }
  const probe = document.createElement('div');
  important(probe, {
    ...shared,
    position: 'absolute',
    display: 'block',
    'box-sizing': 'border-box',
    left: '0px',
    top: '0px',
    width: '1000px',
    height: '1000px',
    visibility: 'hidden',
    background: 'transparent',
  });
  layer.appendChild(probe);
  const p = probe.getBoundingClientRect();
  probe.remove();
  const kx = p.width / 1000;
  const ky = p.height / 1000;
  if (!(kx > 0) || !(ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky)) {
    return { ok: false, reason: 'the mask layer has no size' };
  }
  for (const r of rects) {
    if (!r || r[2] - r[0] <= 0 || r[3] - r[1] <= 0) continue;
    const box = document.createElement('div');
    important(box, {
      ...shared,
      position: 'absolute',
      display: 'block',
      'box-sizing': 'border-box',
      left: `${(r[0] - p.left) / kx}px`,
      top: `${(r[1] - p.top) / ky}px`,
      width: `${(r[2] - r[0]) / kx}px`,
      height: `${(r[3] - r[1]) / ky}px`,
      background: a.color,
    });
    layer.appendChild(box);
  }
  return { ok: true, rects, dpr: window.devicePixelRatio };
}

const LAYER_SOURCE = String(maskLayer);

/** `p`, or undefined after `ms` or on an error: for clean-up that must not hang. */
async function quietly<T>(p: Promise<T>, ms = 2_000): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The default `FrozenCapturer`, over CDP. */
export const captureFrozen: FrozenCapturer = async (page, req) => {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`the masked capture took over ${req.timeoutMs} ms`)),
      req.timeoutMs,
    );
  });
  expired.catch(() => undefined);
  const step = <T>(p: Promise<T>): Promise<T> => Promise.race([p, expired]);
  let contextId: number | undefined;
  let frozen = false;
  const layer = async (mode: LayerArgs['mode']) => {
    const args: LayerArgs = {
      mode,
      attr: req.attr,
      nonce: req.nonce,
      color: req.color,
      fieldSelector: req.fieldSelector,
      layerAttr: MASK_LAYER_ATTRIBUTE,
      maxBoxes: req.maxBoxes,
      maxNodes: req.maxNodes,
    };
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression: `(${LAYER_SOURCE})(${JSON.stringify(args)})`,
      contextId,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(`the mask layer failed: ${exceptionDetails.text}`);
    const value = result.value as LayerResult | undefined;
    if (!value || !value.ok) throw new Error(value?.reason ?? 'the mask layer gave no result');
    return value;
  };
  try {
    const { frameTree } = await step(cdp.send('Page.getFrameTree'));
    const world = await step(
      cdp.send('Page.createIsolatedWorld', {
        frameId: frameTree.frame.id,
        worldName: 'clear-a11y-mask',
        grantUniveralAccess: false,
      }),
    );
    contextId = world.executionContextId;
    await step(cdp.send('Animation.enable'));
    // Set first, so the finally puts the rate back even if this call fails half way.
    frozen = true;
    await step(cdp.send('Animation.setPlaybackRate', { playbackRate: 0 }));
    const drawn = await step(layer('draw'));
    const before = await step(layer('read'));
    const metrics = await step(cdp.send('Page.getLayoutMetrics'));
    const vv = metrics.cssVisualViewport;
    const viewport = page.viewportSize() ?? {
      width: metrics.cssLayoutViewport.clientWidth,
      height: metrics.cssLayoutViewport.clientHeight,
    };
    const area = capturedArea(req.clip, viewport);
    if (!area) throw new Error('the captured area is empty');
    const dpr = drawn.dpr > 0 && Number.isFinite(drawn.dpr) ? drawn.dpr : 1;
    const zoom = vv.scale > 0 ? vv.scale : 1;
    const shot = await step(
      cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: {
          x: vv.pageX + area.x,
          y: vv.pageY + area.y,
          width: area.width,
          height: area.height,
          scale: req.scale === 'css' ? zoom / dpr : zoom,
        },
        captureBeyondViewport: false,
        fromSurface: true,
      }),
    );
    const after = await step(layer('read'));
    return {
      png: Buffer.from(shot.data, 'base64'),
      area,
      drawn: drawn.rects,
      before: before.rects,
      after: after.rects,
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (contextId !== undefined) await quietly(layer('remove'));
    if (frozen) {
      await quietly(cdp.send('Animation.setPlaybackRate', { playbackRate: 1 }));
      await quietly(cdp.send('Animation.disable'));
    }
    await quietly(cdp.detach());
  }
};
