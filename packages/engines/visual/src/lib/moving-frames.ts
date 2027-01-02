import {
  detectContrastOverMovingBackground,
  type FrameContrast,
  type MovingContrastVerdict,
} from '../rules/contrast-over-background.js';
import type { Rgba } from './color.js';
import type { VisualRun } from './context.js';
import { stepPage } from './flash.js';
import type { Box } from './geometry.js';
import type { GlyphContrast, RgbaImage } from './pixels.js';

/*
 * Text over a moving background (#188 lead 3): video, a carousel, an animated gradient, a canvas
 * that repaints. One screenshot shows whichever frame the capture caught, so the verdict changed
 * from run to run. Instead, the text is measured in several frames. The page's Web Animations
 * (CSS animations and transitions too), videos and SMIL animations are paused and stepped to
 * fixed page times with the flash check's `stepPage` (#176), so the frames are the same on every
 * run, and everything is put back afterwards. See
 * docs/decisions/2027-01-02-contrast-moving-backgrounds.md.
 */

/**
 * Page times the frames are taken at (ms), from the start of each stepped animation: 8 frames
 * over 8 seconds, spaced unevenly so an animation whose period divides the step can't show the
 * same frame every time.
 */
export const FRAME_TIMES_MS: readonly number[] = [0, 900, 2100, 3200, 4400, 5700, 6800, 8000];
/** The window the frames cover (ms). A finite animation that ends inside it is held at its end. */
export const FRAME_WINDOW_MS = FRAME_TIMES_MS[FRAME_TIMES_MS.length - 1] ?? 8000;
/** Candidates measured frame by frame per page view; the others keep the single shot. */
export const MAX_MOVING_CANDIDATES = 6;
/** Share of the time left when the text-contrast pass starts that frames may use, and its ceiling. */
export const MOVING_SHARE = 0.25;
export const MOVING_MAX_MS = 12_000;

/** Pure: until when candidates may be measured frame by frame (epoch ms). */
export function movingTimeUntil(start: number, timeLeft: number): number {
  return start + Math.max(0, Math.min(MOVING_MAX_MS, timeLeft * MOVING_SHARE));
}

/** A channel difference above this counts as a changed pixel between two frames. */
const FRAME_CHANNEL_DELTA = 8;
/** Share of changed pixels above which two frames differ (anti-aliasing noise stays below it). */
const FRAME_CHANGED_SHARE = 0.005;

/**
 * Pure: true when two captures of the same area differ: a different size, or more than 0.5% of
 * pixels changed by more than 8 levels in a channel.
 */
export function framesDiffer(a: RgbaImage, b: RgbaImage): boolean {
  if (a.width !== b.width || a.height !== b.height) return true;
  const pixels = a.width * a.height;
  if (!pixels) return false;
  const limit = pixels * FRAME_CHANGED_SHARE;
  let changed = 0;
  for (let i = 0; i < pixels; i++) {
    const o = i * 4;
    const d = Math.max(
      Math.abs((a.data[o] ?? 0) - (b.data[o] ?? 0)),
      Math.abs((a.data[o + 1] ?? 0) - (b.data[o + 1] ?? 0)),
      Math.abs((a.data[o + 2] ?? 0) - (b.data[o + 2] ?? 0)),
    );
    if (d > FRAME_CHANNEL_DELTA && ++changed > limit) return true;
  }
  return false;
}

/** What was paused on the scan's page for the frames, to put back afterwards. */
interface MovingSaved {
  animations: Map<Animation, number | null>;
  videos: Map<HTMLVideoElement, number>;
  svgs: Map<SVGSVGElement, number>;
}

declare global {
  interface Window {
    __ca11yMovingSaved?: MovingSaved;
  }
}

/**
 * Runs in the page: the probe ids among `ids` whose text has something moving behind or around
 * it, at most `max`: a running Web Animation (CSS animation, transition or script) that lasts
 * longer than `windowMs` or forever, on an element whose box meets the text's; a playing video;
 * a canvas; or an SVG with SMIL animations. Top document only (the stepping reaches no frames).
 * Self-contained.
 */
export function movingCandidates(args: { ids: number[]; max: number; windowMs: number }): number[] {
  const V = window.__ca11yVisual;
  const boxes: DOMRect[] = [];
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
    if (Number.isFinite(end) && end <= args.windowMs) continue;
    const target = (a.effect as KeyframeEffect | null)?.target;
    if (target) boxes.push(target.getBoundingClientRect());
  }
  for (const v of Array.from(document.querySelectorAll('video')))
    if (!v.paused && !v.ended) boxes.push(v.getBoundingClientRect());
  for (const c of Array.from(document.querySelectorAll('canvas')))
    boxes.push(c.getBoundingClientRect());
  for (const s of Array.from(document.querySelectorAll('svg')))
    if (s.querySelector('animate, animateTransform, animateMotion, set'))
      boxes.push(s.getBoundingClientRect());
  const live = boxes.filter((b) => b.width >= 1 && b.height >= 1);
  if (!live.length) return [];
  const out: number[] = [];
  for (const id of args.ids) {
    if (out.length >= args.max) break;
    const el = V.element(id);
    if (!el || !el.isConnected || el.ownerDocument !== document) continue;
    const r = el.getBoundingClientRect();
    const meets = live.some(
      (b) => b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom,
    );
    if (meets) out.push(id);
  }
  return out;
}

/**
 * Runs in the page: pauses every running Web Animation, playing video and SMIL animation, and
 * sets them up for `stepPage` (`window.__ca11yFlash`). Animations that last longer than
 * `windowMs` or forever replay from their own start, so frame `t` is the same on every run; one
 * that ends sooner is held at its end, the way a reader sees it once it settles. What was running
 * is remembered for `thawMovingFrames`. Self-contained.
 */
export function freezeMovingFrames(windowMs: number): number {
  const state: NonNullable<Window['__ca11yFlash']> = {
    animations: new Map(),
    videos: [],
    svgs: [],
  };
  const saved: MovingSaved = { animations: new Map(), videos: new Map(), svgs: new Map() };
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const rate = a.playbackRate || 1;
    const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
    saved.animations.set(a, a.currentTime === null ? null : Number(a.currentTime));
    a.pause();
    const stepped = !Number.isFinite(end) || end > windowMs;
    state.animations.set(a, stepped ? { base: 0, rate } : { base: rate > 0 ? end : 0, rate: 0 });
  }
  for (const v of Array.from(document.querySelectorAll('video'))) {
    if (v.paused || v.ended) continue;
    saved.videos.set(v, v.currentTime);
    v.pause();
    state.videos.push({ el: v, loop: v.loop });
  }
  for (const svg of Array.from(document.querySelectorAll('svg'))) {
    if (svg.ownerSVGElement || svg.animationsPaused()) continue;
    if (!svg.querySelector('animate, animateTransform, animateMotion, set')) continue;
    saved.svgs.set(svg, svg.getCurrentTime());
    svg.pauseAnimations();
    state.svgs.push(svg);
  }
  window.__ca11yFlash = state;
  window.__ca11yMovingSaved = saved;
  return state.animations.size + state.videos.length + state.svgs.length;
}

/**
 * Runs in the page: puts back what `freezeMovingFrames` paused, each at the time it was paused
 * (real time passed meanwhile, as if it had been paused), and lets animations that started while
 * the frames were taken run on. Self-contained.
 */
export function thawMovingFrames(): void {
  const state = window.__ca11yFlash;
  const saved = window.__ca11yMovingSaved;
  delete window.__ca11yFlash;
  delete window.__ca11yMovingSaved;
  if (!state) return;
  for (const a of state.animations.keys()) {
    try {
      const at = saved?.animations.get(a);
      if (at !== undefined && at !== null) a.currentTime = at;
      a.play();
    } catch {
      // An animation the page cancelled meanwhile.
    }
  }
  for (const { el } of state.videos) {
    const at = saved?.videos.get(el);
    if (at !== undefined) el.currentTime = at;
    // A video that played before plays again; a browser that refuses (unmuted sound) leaves it.
    void el.play().catch(() => undefined);
  }
  for (const svg of state.svgs) {
    const at = saved?.svgs.get(svg);
    if (at !== undefined) svg.setCurrentTime(at);
    svg.unpauseAnimations();
  }
}

/** Runs in the page: resolves after the next two paints, or 100 ms. Self-contained. */
export function nextPaint(): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = () => resolve();
    requestAnimationFrame(() => requestAnimationFrame(done));
    setTimeout(done, 100);
  });
}

/** One frame of a candidate, captured by the caller (`contrast.ts`). */
export interface CapturedFrame {
  glyphs: GlyphContrast | undefined;
  /** The capture covered all the text and enough glyph pixels (`isVerifiedPass`). */
  complete: boolean;
  /** The shot with the text hidden: the background alone. */
  hidden: RgbaImage;
  /** The text's box in the viewport (for the crop of the worst frame). */
  text: Box;
  /** The background colors under a sample of the glyph pixels, for a suggested color. */
  backgrounds: Rgba[];
}

/** Captures the candidate as the page shows it now (screenshots must allow animations). */
export type FrameCapture = () => Promise<CapturedFrame | undefined>;

/** A candidate measured in every frame. */
export interface MovingMeasure {
  frames: (FrameContrast & { complete: boolean; backgrounds: CapturedFrame['backgrounds'] })[];
  /** False when the background changed while everything the engine steps was paused. */
  controlled: boolean;
  verdict: MovingContrastVerdict;
  /** The worst frame's crop, taken while it was shown (masked on a flow step, ADR 0036). */
  png?: Uint8Array;
}

/**
 * Measures one candidate in every frame of `FRAME_TIMES_MS`. Resolves `'static'` when the
 * background is the same in every frame (the single shot then measures it, as before), and
 * undefined when the frames couldn't be taken. After the last frame, frame 0 is shown again: a
 * background that differs from the first capture changed on a clock the engine doesn't step (a
 * script timer, a canvas), so those frames were sampled, not stepped (`controlled` false).
 */
export async function measureMovingFrames(
  run: VisualRun,
  threshold: number,
  colorKnown: boolean,
  capture: FrameCapture,
): Promise<MovingMeasure | 'static' | undefined> {
  const { page } = run.ctx;
  const showAt = async (t: number): Promise<void> => {
    await page.evaluate(stepPage, { t, dt: 0 });
    await page.evaluate(nextPaint);
  };
  await page.evaluate(freezeMovingFrames, FRAME_WINDOW_MS);
  try {
    const captured: (CapturedFrame | undefined)[] = [];
    for (const t of FRAME_TIMES_MS) {
      await showAt(t);
      captured.push(await capture());
    }
    const first = captured[0];
    if (!first) return undefined;
    if (captured.every((f) => f && !framesDiffer(first.hidden, f.hidden))) return 'static';
    await showAt(0);
    const again = await capture();
    const controlled = !!again && !framesDiffer(first.hidden, again.hidden);
    const frames = FRAME_TIMES_MS.map((atMs, i) => {
      const f = captured[i];
      return {
        atMs,
        glyphs: f?.glyphs,
        complete: f?.complete ?? false,
        backgrounds: f?.backgrounds ?? [],
      };
    });
    const verdict = detectContrastOverMovingBackground(frames, threshold, {
      controlled,
      colorKnown,
    });
    const out: MovingMeasure = { frames, controlled, verdict };
    const worst = verdict.worst === undefined ? undefined : captured[verdict.worst];
    if (verdict.tier && worst && verdict.worst !== undefined && run.canSaveShot()) {
      await showAt(FRAME_TIMES_MS[verdict.worst] ?? 0);
      const crop = await run.grabViewportArea(worst.text, 16, true, 'allow');
      if (crop) out.png = crop.png;
    }
    return out;
  } finally {
    // A failed put-back (the page went away) must not hide the measurement's own error.
    await page.evaluate(thawMovingFrames).catch(() => undefined);
  }
}

/** Pure: the frames' evidence, one entry per frame (ratios rounded to two places). */
export function frameEvidence(m: MovingMeasure): Record<string, unknown> {
  const r = (n: number) => Number(n.toFixed(2));
  const worst = m.verdict.worst === undefined ? undefined : m.frames[m.verdict.worst];
  return {
    frames: {
      count: m.frames.length,
      windowMs: FRAME_WINDOW_MS,
      mode: m.controlled ? 'stepped' : 'sampled',
      failing: m.verdict.failing,
      measured: m.verdict.measured,
      ...(worst ? { worstAtMs: worst.atMs } : {}),
      ratios: m.frames.map((f) =>
        f.glyphs
          ? { atMs: f.atMs, median: r(f.glyphs.median), p10: r(f.glyphs.p10) }
          : { atMs: f.atMs, median: null, p10: null },
      ),
    },
  };
}
