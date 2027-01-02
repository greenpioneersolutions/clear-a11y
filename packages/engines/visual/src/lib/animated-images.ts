import { ensureHelpers, type Page, type PageHelpers } from '@clear-a11y/browser';
import {
  animatedImageVerdict,
  animatedImageWithoutPauseRule,
  animationLength,
  isImageCandidate,
  type AnimationLength,
} from '../rules/animated-image-without-pause.js';
import {
  PAGE_PAUSE_CONTROL_NAME,
  PAUSE_CONTROL_NAME,
  type PauseControlState,
} from '../rules/motion-without-pause.js';
import type { VisualRun } from './context.js';
import { readImageAnimation, type ImageAnimation } from './image-frames.js';
import { isGone, pauseControlCandidates } from './motion.js';

/** At most this many image files are downloaded and read per page. */
const MAX_IMAGES = 20;
/** Files larger than this are read only up to here (counts become lower bounds). */
const MAX_BYTES = 8 * 1024 * 1024;
/** Time a download may take. */
const FETCH_TIMEOUT_MS = 5_000;
/** Time for a `<picture>` to pick its source again after the motion preference changes. */
const MEDIA_SWITCH_MS = 300;

/** An `<img>` (or image button) on the page, read in the page. */
export interface ImageOnPage {
  selector: string;
  /** The image file the browser shows now. */
  url: string;
  width: number;
  height: number;
  progressLike: boolean;
  otherText: number;
  /** Inside a `<picture>` with a source for `prefers-reduced-motion`. */
  motionSource: boolean;
}

/** Runs in the page: visible images with the file each one shows. Self-contained. */
export function listImages(max: number): ImageOnPage[] {
  const h = window.__clearA11y as PageHelpers;
  const PROGRESS =
    '[role="progressbar"], progress, [aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i], [id*="spinner" i], [id*="loader" i], [id*="loading" i]';
  const LOADING_NAME = /spinner|loader|loading|throbber/i;
  const otherText = (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().length;
  const out: ImageOnPage[] = [];
  for (const el of Array.from(document.querySelectorAll('img, input[type="image" i]'))) {
    if (out.length >= max) break;
    if (!h.isVisible(el)) continue;
    const img = el as HTMLImageElement & HTMLInputElement;
    const url = (el instanceof HTMLImageElement ? img.currentSrc : '') || img.src;
    if (!url || url.startsWith('blob:')) continue;
    const r = el.getBoundingClientRect();
    const picture = el.parentElement?.tagName === 'PICTURE' ? el.parentElement : null;
    out.push({
      selector: h.selector(el),
      url,
      width: Math.round(r.width),
      height: Math.round(r.height),
      progressLike:
        !!el.closest(PROGRESS) ||
        LOADING_NAME.test(`${img.getAttribute('src') ?? ''} ${img.alt ?? ''} ${img.className}`),
      otherText,
      motionSource: !!picture?.querySelector('source[media*="prefers-reduced-motion" i]'),
    });
  }
  return out;
}

/** Runs in the page: the file each selector's image shows now ('' when gone). */
export function currentImageUrls(selectors: string[]): string[] {
  return selectors.map((s) => {
    const el = document.querySelector(s) as (HTMLImageElement & HTMLInputElement) | null;
    if (!el) return '';
    return (el instanceof HTMLImageElement ? el.currentSrc : '') || el.src || '';
  });
}

/**
 * Downloads an image file through the browser context (its cookies, so signed-in images load too),
 * or reads a `data:` URL, up to 8 MB. Null for other schemes and failed requests.
 */
export async function fetchImageBytes(page: Page, url: string): Promise<Uint8Array | null> {
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    if (comma < 0) return null;
    const meta = url.slice(5, comma);
    const data = url.slice(comma + 1);
    const buf = meta.endsWith(';base64')
      ? Buffer.from(data, 'base64')
      : Buffer.from(decodeURIComponent(data), 'latin1');
    return new Uint8Array(buf.subarray(0, MAX_BYTES));
  }
  if (!/^https?:/i.test(url)) return null;
  const res = await page.request.get(url, {
    timeout: FETCH_TIMEOUT_MS,
    maxRetries: 0,
    // Only the first 8 MB are read; servers that ignore ranges send the whole file.
    headers: { Range: `bytes=0-${MAX_BYTES - 1}` },
  });
  if (!res.ok()) return null;
  const body = await res.body();
  return new Uint8Array(body.subarray(0, MAX_BYTES));
}

/** Downloads and reads image files, once per URL. */
class ImageReader {
  private readonly cache = new Map<string, Promise<ImageAnimation | null>>();

  constructor(private readonly page: Page) {}

  read(url: string): Promise<ImageAnimation | null> {
    let hit = this.cache.get(url);
    if (!hit) {
      hit = this.fetch(url)
        .then((bytes) => (bytes ? readImageAnimation(bytes) : null))
        .catch(() => null);
      this.cache.set(url, hit);
    }
    return hit;
  }

  private fetch(url: string): Promise<Uint8Array | null> {
    return fetchImageBytes(this.page, url);
  }

  async lengthOf(url: string): Promise<AnimationLength | null> {
    const a = await this.read(url);
    return a ? animationLength(a) : null;
  }
}

const wait = (page: Page, ms: number) =>
  page.evaluate((t) => new Promise<void>((r) => setTimeout(r, t)), ms);

const stops = (length: AnimationLength | null) => length === 'still' || length === 'short';

/**
 * SC 2.2.2 for animated images: GIF, APNG and WebP animations play inside the image decoder,
 * where neither `getAnimations()` nor a MutationObserver sees them. Their files are downloaded
 * and their frame headers read instead (`readImageAnimation`).
 *
 * 1. List visible images. For those inside a `<picture>` with a `prefers-reduced-motion` source,
 *    read which file shows with and without reduced motion.
 * 2. Read each file: frames, length of one play, number of plays.
 * 3. For animations that loop forever or play more than five seconds (or can't be timed), look
 *    for a pause, stop or hide control nearby (the same search as the motion check), activate it
 *    and check the image is gone or now shows a still file.
 *
 * Runs last among the visual phases, default state only: it may click controls.
 */
export async function checkAnimatedImages(run: VisualRun): Promise<void> {
  const { ctx } = run;
  const page = ctx.page;
  await ensureHelpers(page);
  const images = (await page.evaluate(listImages, MAX_IMAGES * 2)).filter(isImageCandidate);
  if (!images.length) return;

  // What most people see (no preference) and what people who asked for reduced motion see.
  const reduceNow = await page.evaluate(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const plain = new Map(images.map((i) => [i.selector, i.url]));
  const reduced = new Map(images.map((i) => [i.selector, i.url]));
  const switching = images.filter((i) => i.motionSource).map((i) => i.selector);
  if (switching.length) {
    await page.emulateMedia({ reducedMotion: reduceNow ? 'no-preference' : 'reduce' });
    await wait(page, MEDIA_SWITCH_MS);
    const other = await page.evaluate(currentImageUrls, switching);
    await page.emulateMedia({ reducedMotion: reduceNow ? 'reduce' : 'no-preference' });
    await wait(page, MEDIA_SWITCH_MS);
    switching.forEach((s, i) => {
      const url = other[i];
      if (!url) return;
      (reduceNow ? plain : reduced).set(s, url);
    });
  }

  const reader = new ImageReader(page);
  const urls = [...new Set(plain.values())].slice(0, MAX_IMAGES);
  const animations = new Map<string, ImageAnimation | null>();
  for (const url of urls) {
    if (run.outOfTime(1_000)) return;
    animations.set(url, await reader.read(url));
  }

  const animated = images.flatMap((img) => {
    const url = plain.get(img.selector) ?? img.url;
    const a = animations.get(url);
    if (!a) return [];
    const length = animationLength(a);
    return length === 'long' || length === 'unknown' ? [{ img, url, a, length }] : [];
  });
  if (!animated.length) return;

  const found = await page.evaluate(pauseControlCandidates, {
    selectors: animated.map((m) => m.img.selector),
    pattern: PAUSE_CONTROL_NAME.source,
    pagePattern: PAGE_PAUSE_CONTROL_NAME.source,
  });
  const controls = new Map<string, { state: PauseControlState; selector: string; name: string }>();
  const clicked = new Set<string>();
  const startUrl = page.url();
  for (const f of found) {
    if (!f.control) continue;
    let state: PauseControlState = 'unverified';
    // An earlier click moved the page on: the control exists but can't be checked here.
    if (page.url() !== startUrl) {
      controls.set(f.selector, { state, selector: f.control, name: f.name });
      continue;
    }
    try {
      // One control may serve several images ("Pause all animations"): click it once.
      if (!clicked.has(f.control))
        await page.locator(f.control).first().click({ timeout: 2_000, noWaitAfter: true });
      clicked.add(f.control);
      await wait(page, MEDIA_SWITCH_MS);
      if (await page.evaluate(isGone, f.selector)) state = 'works';
      else {
        const [now] = await page.evaluate(currentImageUrls, [f.selector]);
        if (now && now !== plain.get(f.selector) && stops(await reader.lengthOf(now)))
          state = 'works';
      }
    } catch (err) {
      ctx.log.debug('animated images: pause control could not be checked', {
        control: f.control,
        error: String(err),
      });
    }
    controls.set(f.selector, { state, selector: f.control, name: f.name });
  }

  for (const { img, url, a, length } of animated) {
    const c = controls.get(img.selector);
    const reducedUrl = reduced.get(img.selector);
    const stopsWithReducedMotion =
      !!reducedUrl && reducedUrl !== url && stops(await reader.lengthOf(reducedUrl));
    const tier = animatedImageVerdict({
      length,
      control: c?.state ?? 'none',
      stopsWithReducedMotion,
    });
    if (!tier) continue;
    const kind = a.format === 'png' ? 'APNG' : a.format.toUpperCase();
    const what =
      length === 'unknown'
        ? `This animated ${kind} image has ${a.frames ?? 'several'} frames, but how long it plays could not be read`
        : a.plays === Infinity
          ? `This animated ${kind} loops forever (${a.frames} frames, ${(a.cycleMs ?? 0) / 1000} s a loop)`
          : `This animated ${kind} plays for ${Math.round(((a.cycleMs ?? 0) * (a.plays ?? 1)) / 100) / 10} seconds`;
    const reducedNote = stopsWithReducedMotion
      ? ' A still image is shown only when the user has turned on "reduce motion" in their system settings.'
      : '';
    const message = c
      ? `${what}, next to other content. The control "${c.name}" (\`${c.selector}\`) looks like it should pause, stop or hide it, but the image kept animating after activating it.${reducedNote}`
      : `${what}, next to other content, and there is no control to pause, stop or hide it.${reducedNote} People with attention or reading difficulties are distracted from the rest of the page.`;
    await run.emit(animatedImageWithoutPauseRule, {
      selector: img.selector,
      tier,
      message,
      ...(tier === 'needs-review'
        ? {
            question:
              length === 'unknown'
                ? 'Does this image stop animating within five seconds, or is there a way on the page to pause, stop or hide it?'
                : c
                  ? `Does "${c.name}" let users pause, stop or hide this animated image?`
                  : 'Is there a way on the page for every user to pause, stop or hide this animated image (not only the system "reduce motion" setting)?',
          }
        : {}),
      evidence: {
        data: {
          url: url.length > 300 ? `${url.slice(0, 299)}…` : url,
          format: a.format,
          frames: a.frames,
          loopMs: a.cycleMs,
          plays: a.plays === Infinity ? 'forever' : a.plays,
          truncated: a.truncated,
          pauseControl: c ? { selector: c.selector, name: c.name, state: c.state } : null,
          stopsWithReducedMotion,
        },
      },
    });
  }
}
