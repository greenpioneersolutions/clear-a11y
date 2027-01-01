import {
  padRect,
  selectorFor,
  toPlaywrightSelector,
  type ElementHandle,
  type Page,
} from '@clear-a11y/browser';
import { formatSpokenAround, readSpokenAround } from '@clear-a11y/engine-at';
import {
  ANNOUNCEMENT_TIMEOUT_MS,
  CROP_MARGIN,
  imageDataUri,
  keyboardPathStart,
  type EncodedImage,
  type FocusVia,
  type LoggedEvidence,
  type RawFocusStop,
} from './evidence.js';
import type { OverlayApi } from './overlay/types.js';
import type { LiveReadStatus } from './screen-reader.js';
import { OVERLAY_GLOBAL } from './overlay/types.js';

/**
 * Browser I/O for the evidence of a logged issue (#182). Each part is captured on its own and a
 * part that fails is left out: evidence never stops an issue from being saved.
 */

type OverlayWindow = Record<string, OverlayApi | undefined>;

export interface CaptureEvidenceOptions {
  /** False when the config turns screenshots off (`output.screenshots`). */
  screenshots: boolean;
  /** Milliseconds for each Playwright step. */
  timeoutMs?: number;
}

async function overlayCapturing(page: Page, on: boolean): Promise<void> {
  await page
    .evaluate(
      ([g, v]) => (window as unknown as OverlayWindow)[g as string]?.capturing(v as boolean),
      [OVERLAY_GLOBAL, on] as const,
    )
    .catch(() => undefined);
}

/** PNG first; JPEG when the PNG is too big for the session. */
async function shoot(take: (type: 'png' | 'jpeg') => Promise<Buffer>): Promise<string | undefined> {
  const png = await take('png');
  const fits = imageDataUri([{ mime: 'image/png', data: png }]);
  if (fits) return fits;
  return imageDataUri([{ mime: 'image/jpeg', data: await take('jpeg') }]);
}

/** The element with a margin, and the visible page. The overlay is hidden while they are taken. */
async function screenshots(
  page: Page,
  el: ElementHandle<Element>,
  timeout: number,
): Promise<Pick<LoggedEvidence, 'screenshot' | 'viewportScreenshot'>> {
  const out: Pick<LoggedEvidence, 'screenshot' | 'viewportScreenshot'> = {};
  await overlayCapturing(page, true);
  try {
    const box = await el.boundingBox().catch(() => null);
    if (box && box.width > 0 && box.height > 0) {
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        sx: window.scrollX,
        sy: window.scrollY,
      }));
      const clip = padRect(
        { x: box.x + size.sx, y: box.y + size.sy, width: box.width, height: box.height },
        CROP_MARGIN,
        size,
      );
      // caret 'initial': hiding the caret would leave an inline style on the page's inputs.
      const crop = await shoot((type) =>
        page.screenshot({
          clip,
          fullPage: true,
          type,
          ...(type === 'jpeg' ? { quality: 80 } : {}),
          animations: 'disabled',
          caret: 'initial',
          timeout,
        }),
      ).catch(() => undefined);
      if (crop) out.screenshot = crop;
    }
    const view = await page
      .screenshot({ type: 'jpeg', quality: 60, caret: 'initial', timeout })
      .then((data) => imageDataUri([{ mime: 'image/jpeg', data }]))
      .catch(() => undefined);
    if (view) out.viewportScreenshot = view;
  } finally {
    await overlayCapturing(page, false);
  }
  return out;
}

/** Most bytes of one crop in an images-of-text gallery (#210): the panel shows several. */
export const MAX_GALLERY_CROP_BYTES = 300_000;
/** Most crops taken for one gallery. */
export const MAX_GALLERY_CROPS = 20;
/** Margin around an image in its gallery crop, in CSS px. */
const GALLERY_CROP_MARGIN = 4;

/**
 * Crops of the images of a gallery (#210 item 5), taken on the live page with the overlay hidden,
 * as `data:` URIs keyed by selector: PNG, or JPEG when the PNG is bigger than
 * `MAX_GALLERY_CROP_BYTES`. An image that isn't visible, or whose crop is still too big, has none:
 * the panel then offers only "Show on page".
 */
export async function captureGalleryCrops(
  page: Page,
  selectors: readonly string[],
  timeout = 5_000,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = [...new Set(selectors)].slice(0, MAX_GALLERY_CROPS);
  if (!wanted.length) return out;
  await overlayCapturing(page, true);
  try {
    for (const selector of wanted) {
      const box = await page
        .locator(toPlaywrightSelector(selector))
        .first()
        .boundingBox({ timeout: 1_000 })
        .catch(() => null);
      if (!box || box.width <= 0 || box.height <= 0) continue;
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        sx: window.scrollX,
        sy: window.scrollY,
      }));
      const clip = padRect(
        { x: box.x + size.sx, y: box.y + size.sy, width: box.width, height: box.height },
        GALLERY_CROP_MARGIN,
        size,
      );
      const take = (type: 'png' | 'jpeg') =>
        page.screenshot({
          clip,
          fullPage: true,
          type,
          ...(type === 'jpeg' ? { quality: 80 } : {}),
          animations: 'disabled',
          caret: 'initial',
          timeout,
        });
      try {
        const png = await take('png');
        const data: EncodedImage =
          png.byteLength <= MAX_GALLERY_CROP_BYTES
            ? { mime: 'image/png', data: png }
            : { mime: 'image/jpeg', data: await take('jpeg') };
        if (data.data.byteLength > MAX_GALLERY_CROP_BYTES) continue;
        const uri = imageDataUri([data]);
        if (uri) out.set(selector, uri);
      } catch {
        // The image left the page or the screenshot failed: no crop for it.
      }
    }
  } finally {
    await overlayCapturing(page, false);
  }
  return out;
}

/** The keyboard path to the element: the overlay's focus trail, when the element was reached by a key. */
async function focusPath(page: Page, el: ElementHandle<Element>): Promise<RawFocusStop[]> {
  const trail = await page.evaluateHandle(
    ([g, target]) =>
      (window as unknown as OverlayWindow)[g as string]?.focusTrail(target as Element) ?? {
        elements: [],
        via: [],
      },
    [OVERLAY_GLOBAL, el] as const,
  );
  try {
    const via = (await (await trail.getProperty('via')).jsonValue()) as FocusVia[];
    const start = keyboardPathStart(Array.isArray(via) ? via : []);
    if (start === undefined) return [];
    const list = await trail.getProperty('elements');
    const props = [...(await list.getProperties()).entries()];
    const handles = props
      .filter(([k]) => /^\d+$/.test(k) && Number(k) >= start)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, h]) => h.asElement())
      .filter((h): h is ElementHandle<Element> => !!h);
    const stops: RawFocusStop[] = [];
    for (const h of handles) {
      try {
        const selector = await selectorFor(h);
        const info = await h.evaluate((node) => {
          const e = node as HTMLElement;
          const r = e.getBoundingClientRect();
          return {
            role: e.getAttribute('role') ?? '',
            name: (e.getAttribute('aria-label') || e.innerText || e.getAttribute('alt') || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 80),
            rect: {
              x: r.x + window.scrollX,
              y: r.y + window.scrollY,
              width: r.width,
              height: r.height,
            },
          };
        });
        stops.push({
          selector,
          ...(info.role ? { role: info.role } : {}),
          ...(info.name ? { name: info.name } : {}),
          rect: info.rect,
        });
      } catch {
        // The element left the page since it had focus: skip the stop.
      }
    }
    await Promise.all(props.map(([, h]) => h.dispose().catch(() => undefined)));
    await list.dispose().catch(() => undefined);
    return stops;
  } finally {
    await trail.dispose().catch(() => undefined);
  }
}

/** The element's accessibility subtree as Playwright's ARIA snapshot (role, name, states, children). */
async function axTree(page: Page, selector: string, timeout: number): Promise<string | undefined> {
  return page
    .locator(toPlaywrightSelector(selector))
    .first()
    .ariaSnapshot({ timeout })
    .catch(() => undefined);
}

/** The promise's value, or undefined when it fails or takes longer than `ms`. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([work.catch(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What engine-at's virtual screen reader says for the element and the items just before and after
 * it, one stop per line. The overlay lives in a shadow root, which the virtual screen reader does
 * not read, so it stays out of the reading. Undefined when the reader never reaches the element
 * (hidden from screen readers) or can't run on the page.
 */
async function announcement(el: ElementHandle<Element>, ms: number): Promise<string | undefined> {
  const around = await within(readSpokenAround(el), ms);
  return around ? formatSpokenAround(around) : undefined;
}

/** How a reading the tester asked for ended, with the reading when there is one. */
export interface ReadAroundOutcome {
  status: Extract<LiveReadStatus, 'read' | 'not-reached' | 'timeout' | 'failed'>;
  /** The reading, one stop per line (engine-at `formatSpokenAround`). Untrusted page text. */
  text?: string;
}

/**
 * Reads `el` with the virtual screen reader when the tester asks for it in the overlay (#398):
 * the same reading a logged issue stores (`announcement` above), with the same time limit.
 * `outcome` settles within `ms`. `walk` settles when the walk in the page ends, which can be after
 * a timeout: the caller waits for it before starting another reading on the page. Read-only.
 */
export function readAroundElement(
  el: ElementHandle<Element>,
  ms: number = ANNOUNCEMENT_TIMEOUT_MS,
): { outcome: Promise<ReadAroundOutcome>; walk: Promise<void> } {
  const work = readSpokenAround(el).then(
    (around): ReadAroundOutcome =>
      around ? { status: 'read', text: formatSpokenAround(around) } : { status: 'not-reached' },
    (): ReadAroundOutcome => ({ status: 'failed' }),
  );
  return {
    outcome: within(work, ms).then((o): ReadAroundOutcome => o ?? { status: 'timeout' }),
    walk: work.then(() => undefined),
  };
}

/**
 * Captures the evidence of an issue logged on `el` (whose selector is `selector`): screenshots
 * (unless turned off), the keyboard path to it, its accessibility-tree snippet and what the
 * virtual screen reader says for it and its neighbours. The result is
 * raw: `createManualFinding` checks and clips it (`assembleEvidence`) before it is stored.
 */
export async function captureLoggedEvidence(
  page: Page,
  el: ElementHandle<Element>,
  selector: string,
  options: CaptureEvidenceOptions,
): Promise<LoggedEvidence> {
  const timeout = options.timeoutMs ?? 5_000;
  const path = await focusPath(page, el).catch(() => [] as RawFocusStop[]);
  const tree = await axTree(page, selector, timeout);
  const said = await announcement(el, Math.max(timeout, ANNOUNCEMENT_TIMEOUT_MS));
  const shots = options.screenshots ? await screenshots(page, el, timeout) : {};
  return {
    ...shots,
    ...(path.length ? { focusPath: path.map((s, index) => ({ index, ...s })) } : {}),
    ...(tree ? { axTree: tree } : {}),
    ...(said ? { announcement: said } : {}),
  };
}
