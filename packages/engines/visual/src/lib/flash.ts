import { ensureHelpers, gotoAndSettle, type Page, type PageHelpers } from '@clear-a11y/browser';
import { flashReport, flashThresholdRule, flashVerdict } from '../rules/flash-threshold.js';
import { fetchImageBytes, listImages } from './animated-images.js';
import type { VisualRun } from './context.js';
import {
  analyzeFlashes,
  FLASH,
  toCells,
  type CellFrame,
  type CellRecording,
  type FlashBox,
  type FlashMeasure,
} from './flash-analysis.js';
import { installFrameClock } from './frame-clock.js';
import { decodeGif, gifFrameAt, type DecodedGif } from './gif-decode.js';
import { readImageAnimation } from './image-frames.js';
import type { RgbaImage } from './pixels.js';
import { decodePng } from './png.js';

/** A page's frame (its main document or an iframe). */
type Frame = ReturnType<Page['mainFrame']>;

/** Image files downloaded and read per page. */
const MAX_IMAGES = 20;
/** Frames (the page and its iframes) whose clock and animations are stepped. */
const MAX_FRAMES = 10;
/** Real time a still probe waits between its screenshots (ms): uneven, so no rhythm hides. */
const PROBE_WAITS = [170, 260, 310];
/** A cell whose mean luminance changes more than this while page time is stopped is uncontrolled. */
const PROBE_LUMINANCE = 0.004;
const PROBE_RED = 1;
/** Time one recorded frame may need (ms): a step, a screenshot and its analysis. */
const FRAME_BUDGET_MS = 400;

export interface FlashOptions {
  /** Page time recorded (ms), at `FLASH.fps` frames a second. */
  observeMs: number;
  timeoutMs: number;
}

/** What was paused on a page (or frame) when its clock was stopped. */
export interface FrozenPage {
  animations: number;
  videos: number;
  svgs: number;
  canvases: number;
  /** Timers and animation frames waiting on the page clock. */
  timers: number;
}

export interface FlashState {
  animations: Map<Animation, { base: number; rate: number }>;
  videos: { el: HTMLVideoElement; loop: boolean }[];
  svgs: SVGSVGElement[];
}

declare global {
  interface Window {
    __ca11yFlash?: FlashState;
  }
}

/**
 * Runs in the page: stops page time (the frame clock), pauses every running CSS animation,
 * transition and Web Animation, every playing video and every SVG with SMIL animations, and hides
 * the images in `hide` (animated GIFs, measured from their files). Each animation is replayed from
 * its own start, the way it played when the page loaded. Self-contained.
 */
export function freezePage(hide: string[]): FrozenPage {
  window.__ca11yFrameClock?.hold();
  const state: FlashState = { animations: new Map(), videos: [], svgs: [] };
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running' && a.playState !== 'finished') continue;
    const rate = a.playbackRate || 1;
    a.pause();
    state.animations.set(a, { base: 0, rate });
  }
  for (const v of Array.from(document.querySelectorAll('video'))) {
    if (v.paused || v.ended) continue;
    v.pause();
    state.videos.push({ el: v, loop: v.loop });
  }
  for (const svg of Array.from(document.querySelectorAll('svg'))) {
    if (!svg.querySelector('animate, animateTransform, animateMotion, set')) continue;
    if (svg.ownerSVGElement) continue;
    svg.pauseAnimations();
    state.svgs.push(svg);
  }
  for (const s of hide) {
    const el = document.querySelector(s) as HTMLElement | null;
    el?.style.setProperty('visibility', 'hidden', 'important');
  }
  window.__ca11yFlash = state;
  return {
    animations: state.animations.size,
    videos: state.videos.length,
    svgs: state.svgs.length,
    canvases: document.querySelectorAll('canvas').length,
    timers: window.__ca11yFrameClock?.pending() ?? 0,
  };
}

/**
 * Runs in the page: moves page time forward by `dt` ms (running timers and animation frames),
 * then shows every paused animation, video and SVG at `t` ms of page time. Animations created
 * since the last step are paused and run on from where they are. Self-contained. The text
 * contrast over moving backgrounds (#188, `moving-frames.ts`) steps with it too, on the scan's
 * own page, with `dt` 0 and no frame clock.
 */
export async function stepPage(args: { t: number; dt: number }): Promise<void> {
  const state = window.__ca11yFlash;
  if (!state) return;
  const clock = window.__ca11yFrameClock;
  if (args.dt > 0) await clock?.advance(args.dt);
  for (const a of document.getAnimations()) {
    if (state.animations.has(a) || a.playState !== 'running') continue;
    const rate = a.playbackRate || 1;
    const now = Number(a.currentTime ?? 0);
    a.pause();
    state.animations.set(a, { base: now - args.t * rate, rate });
  }
  for (const [a, { base, rate }] of state.animations) {
    try {
      a.currentTime = Math.max(0, base + args.t * rate);
    } catch {
      state.animations.delete(a);
    }
  }
  const seeks: Promise<void>[] = [];
  for (const { el, loop } of state.videos) {
    const d = Number.isFinite(el.duration) ? el.duration : Infinity;
    const at = args.t / 1000;
    const target = loop && d > 0 && d !== Infinity ? at % d : Math.min(at, d);
    if (Math.abs(el.currentTime - target) < 1e-3) continue;
    seeks.push(
      new Promise<void>((resolve) => {
        const done = () => resolve();
        el.addEventListener('seeked', done, { once: true });
        // Without the frame clock (the text-contrast frames step the scan's own page, #188), the
        // page's timers run on real time, so its own setTimeout is the fallback.
        void (clock ? clock.sleep(500) : new Promise<void>((r) => setTimeout(r, 500))).then(done);
        el.currentTime = target;
      }),
    );
  }
  for (const svg of state.svgs) svg.setCurrentTime(args.t / 1000);
  await Promise.all(seeks);
}

/**
 * Runs in the page: the element that best stands for a flashing box (viewport CSS px): the one
 * at the box's center, or its closest ancestor that covers most of the box. Self-contained.
 */
export function elementForBox(box: FlashBox): string {
  const h = window.__clearA11y as PageHelpers;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const start = document.elementFromPoint(cx, cy);
  if (!start) return 'body';
  const area = Math.max(1, box.width * box.height);
  let pick: Element = start;
  for (let e: Element | null = start; e && e !== document.documentElement; e = e.parentElement) {
    const r = e.getBoundingClientRect();
    const ix = Math.max(0, Math.min(r.right, box.x + box.width) - Math.max(r.left, box.x));
    const iy = Math.max(0, Math.min(r.bottom, box.y + box.height) - Math.max(r.top, box.y));
    pick = e;
    if (ix * iy >= 0.6 * area) break;
  }
  return h.selector(pick);
}

/** Pure: reduces an image shown at `width` x `height` CSS px to cells, sampling 4 x 4 points a cell. */
export function scaledCells(
  img: RgbaImage,
  width: number,
  height: number,
  cellPx: number,
): CellFrame & { cols: number; rows: number } {
  const cols = Math.floor(width / cellPx);
  const rows = Math.floor(height / cellPx);
  const sample: RgbaImage = {
    width: cols * 4,
    height: rows * 4,
    data: new Uint8Array(cols * rows * 64),
  };
  for (let y = 0; y < sample.height; y++) {
    const sy = Math.min(
      img.height - 1,
      Math.floor(((y + 0.5) / sample.height) * ((rows * cellPx) / height) * img.height),
    );
    for (let x = 0; x < sample.width; x++) {
      const sx = Math.min(
        img.width - 1,
        Math.floor(((x + 0.5) / sample.width) * ((cols * cellPx) / width) * img.width),
      );
      const from = (sy * img.width + sx) * 4;
      sample.data.set(img.data.subarray(from, from + 4), (y * sample.width + x) * 4);
    }
  }
  return toCells(sample, 4);
}

/** Pure: an animated GIF shown at `width` x `height` CSS px, as a recording of `count` frames. */
export function gifRecording(
  gif: DecodedGif,
  width: number,
  height: number,
  count: number,
  fps: number = FLASH.fps,
): CellRecording {
  const cache = new Map<number, CellFrame & { cols: number; rows: number }>();
  const frames: CellFrame[] = [];
  let cols = 0;
  let rows = 0;
  for (let i = 0; i < count; i++) {
    const index = gifFrameAt(gif, Math.round((i * 1000) / fps));
    let cells = cache.get(index);
    if (!cells) {
      cells = scaledCells((gif.frames[index] ?? gif.frames[0])!.image, width, height, FLASH.cellPx);
      cache.set(index, cells);
    }
    cols = cells.cols;
    rows = cells.rows;
    frames.push(cells);
  }
  return { cols, rows, cellPx: FLASH.cellPx, frames };
}

/** Pure: cells (1) whose values differ between any two still captures. */
export function changedCells(stills: CellFrame[], dilate = 1, cols = 0, rows = 0): Uint8Array {
  const first = stills[0];
  const size = first?.lum.length ?? 0;
  const mark = new Uint8Array(size);
  for (const s of stills.slice(1)) {
    for (let c = 0; c < size; c++) {
      if (
        Math.abs((s.lum[c] ?? 0) - (first?.lum[c] ?? 0)) > PROBE_LUMINANCE ||
        Math.abs((s.red[c] ?? 0) - (first?.red[c] ?? 0)) > PROBE_RED
      )
        mark[c] = 1;
    }
  }
  if (!dilate || !cols || !rows) return mark;
  const out = new Uint8Array(size);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!mark[y * cols + x]) continue;
      for (let dy = -dilate; dy <= dilate; dy++)
        for (let dx = -dilate; dx <= dilate; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out[ny * cols + nx] = 1;
        }
    }
  return out;
}

const viewportCells = async (page: Page): Promise<CellFrame & { cols: number; rows: number }> =>
  toCells(
    decodePng(await page.screenshot({ scale: 'css', caret: 'hide', animations: 'allow' })),
    FLASH.cellPx,
  );

/** Runs `fn` in the page and each iframe, ignoring frames that went away. */
async function inFrames<A, R>(
  frames: Frame[],
  fn: (arg: A) => R | Promise<R>,
  arg: A,
): Promise<R[]> {
  const out: R[] = [];
  for (const f of frames) {
    try {
      // Playwright's evaluate types can't follow a generic argument through.
      out.push((await f.evaluate(fn as never, arg as never)) as R);
    } catch {
      // A detached or navigating frame: it is left as it is.
    }
  }
  return out;
}

const emitFlash = async (
  run: VisualRun,
  m: FlashMeasure,
  selector: string,
  source: string,
  extra: Record<string, unknown>,
): Promise<void> => {
  const { tier, reason } = flashVerdict(m);
  const { message, question } = flashReport(m, reason, source);
  await run.emit(flashThresholdRule, {
    selector,
    tier,
    message,
    ...(question ? { question } : {}),
    evidence: {
      data: {
        flash: {
          kind: m.kind,
          reason,
          transitionsInOneSecond: m.transitions,
          coherence: m.coherence,
          fps: FLASH.fps,
          areaPx: m.areaPx,
          areaLimitPx: m.limitPx,
          box: m.box,
          atMs: m.atMs,
          ...extra,
        },
      },
    },
  });
};

/**
 * SC 2.3.1 (opt-in, `visual.flash`): records the page at 30 frames a second of page time and
 * measures general and red flashes (`analyzeFlashes`, after EA's IRIS).
 *
 * 1. Opens the page again on its own tab with a frame clock installed (`installFrameClock`) and
 *    `prefers-reduced-motion: no-preference`, lists its images and decodes animated GIFs.
 * 2. Stops page time, pauses animations, videos and SVG animations, and hides the animated GIFs.
 * 3. Takes four screenshots over about 3/4 of a second while page time is stopped, and four more
 *    after the recording: cells that still change (APNG or WebP images, CSS background images,
 *    workers) are uncontrolled and never give a violation. A page where nothing can move and
 *    nothing changes is not recorded at all.
 * 4. Steps page time 1/30 s at a time for `observeMs`, screenshotting the viewport after each step.
 *    Animations, videos and SVG animations replay from their own start; timers run on from now.
 * 5. Analyses the recording, and each animated GIF on its own timeline at its shown size.
 *
 * Default state only; runs in parallel with the other checks, like the motion check. Resolves
 * `false` when the time budget cut the GIF list or the recording short (the engine then reports
 * the `flash` family incomplete), `true` when it finished.
 */
export async function checkFlash(run: VisualRun, opts: FlashOptions): Promise<boolean> {
  const { ctx } = run;
  const page = await ctx.page.context().newPage();
  try {
    await page.addInitScript(installFrameClock);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoAndSettle(page, ctx.url, opts.timeoutMs);
    await ensureHelpers(page);
    const count = Math.max(2, Math.round((opts.observeMs * FLASH.fps) / 1000) + 1);
    let cut = false;

    // Animated GIFs play on the browser's own clock: decoded from their files instead.
    const gifs: { selector: string; width: number; height: number; gif: DecodedGif }[] = [];
    const images = await page.evaluate(listImages, MAX_IMAGES * 2);
    const seen = new Map<string, DecodedGif | null>();
    for (const img of images) {
      if (gifs.length >= MAX_IMAGES) break;
      if (run.outOfTime(5_000)) {
        cut = true;
        break;
      }
      if (img.width < FLASH.cellPx || img.height < FLASH.cellPx) continue;
      let gif = seen.get(img.url);
      if (gif === undefined) {
        gif = null;
        const bytes =
          seen.size < MAX_IMAGES ? await fetchImageBytes(page, img.url).catch(() => null) : null;
        const a = bytes ? readImageAnimation(bytes) : null;
        if (bytes && a?.format === 'gif' && (a.frames ?? 0) > 1)
          gif = decodeGif(bytes, { maxMs: opts.observeMs + 200 });
        seen.set(img.url, gif);
      }
      if (gif && gif.frames.length > 1)
        gifs.push({ selector: img.selector, width: img.width, height: img.height, gif });
    }

    const frames = page.frames().slice(0, MAX_FRAMES);
    const main = page.mainFrame();
    const frozen = [
      ...(await inFrames(
        [main],
        freezePage,
        gifs.map((g) => g.selector),
      )),
      ...(await inFrames(
        frames.filter((f) => f !== main),
        freezePage,
        [] as string[],
      )),
    ];
    const moving = frozen.some((f) => f.animations || f.videos || f.svgs || f.canvases || f.timers);

    // Still probes, before and after the recording: what changes while page time is stopped
    // isn't stepped by us.
    const probe = async (): Promise<(CellFrame & { cols: number; rows: number })[]> => {
      const shots = [await viewportCells(page)];
      for (const ms of PROBE_WAITS) {
        await new Promise((r) => setTimeout(r, ms));
        shots.push(await viewportCells(page));
      }
      return shots;
    };
    let recording: CellRecording | null = null;
    let uncontrolled: Uint8Array | undefined;
    const before = await probe();
    const still = before[0] as CellFrame & { cols: number; rows: number };
    const drifting = changedCells(before, 0).some((v) => v === 1);
    if (moving || drifting) {
      const recorded: CellFrame[] = [];
      let prev = 0;
      for (let i = 0; i < count; i++) {
        if (i > 0 && run.outOfTime(FRAME_BUDGET_MS)) {
          cut = true;
          break;
        }
        const t = Math.round((i * 1000) / FLASH.fps);
        await inFrames(frames, stepPage, { t, dt: t - prev });
        prev = t;
        recorded.push(await viewportCells(page));
      }
      recording = { cols: still.cols, rows: still.rows, cellPx: FLASH.cellPx, frames: recorded };
      const after = await probe();
      const a = changedCells(before, 1, still.cols, still.rows);
      const z = changedCells(after, 1, still.cols, still.rows);
      uncontrolled = a.map((v, c) => v | (z[c] ?? 0));
    }

    if (recording) {
      for (const m of analyzeFlashes(recording, uncontrolled ? { uncontrolled } : {})) {
        const selector = await page.evaluate(elementForBox, m.box).catch(() => 'body');
        await emitFlash(run, m, selector, 'This area of the page', {
          recordedMs: Math.round(((recording.frames.length - 1) * 1000) / FLASH.fps),
        });
      }
    }
    for (const g of gifs) {
      const rec = gifRecording(g.gif, g.width, g.height, count);
      for (const m of analyzeFlashes(rec)) {
        await emitFlash(run, m, g.selector, 'This animated GIF', {
          gifFrames: g.gif.frames.length,
          gifPlays: g.gif.plays === Infinity ? 'forever' : g.gif.plays,
        });
      }
    }
    return !cut;
  } finally {
    await page.close().catch(() => undefined);
  }
}
