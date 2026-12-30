import { randomBytes } from 'node:crypto';
import type { JSHandle, Locator, Page, PageScreenshotOptions } from 'playwright';
import type {
  ArtifactSink,
  Logger,
  PageContext,
  PreparedMask,
  ScreenshotMasking,
} from './types.js';

/**
 * Screenshot masking on recorded-flow steps (ADR 0036, section 4). When a flow typed a value from
 * a placeholder, every screenshot taken on its pages covers, in a solid colour, every form field
 * that could hold typed text and every element whose text shows one of the values, before the image
 * is cropped or saved. A screenshot whose mask can't be computed is never taken, and the artifact
 * sink of those pages stores only images taken with the mask (`maskedArtifactSink`), so an engine
 * that captures pixels another way (a raw `page.screenshot`, a CDP capture) has them dropped.
 */

/** The mask colour: solid black, the usual colour of a redaction. */
export const SCREENSHOT_MASK_COLOR = '#000000';

/** Time allowed to find what to mask before one screenshot. Past it, the screenshot isn't taken. */
export const SCREENSHOT_MASK_TIMEOUT_MS = 3_000;

/**
 * Most elements and characters of page text read to look for values shown on the page. A page
 * with more gets no screenshots on a flow step: the check couldn't cover all of its text.
 */
export const SCREENSHOT_MASK_LIMITS = { maxElements: 20_000, maxChars: 500_000 } as const;

/** The attribute that marks, for one screenshot, the elements whose text shows a value. */
export const SCREENSHOT_MASK_ATTRIBUTE = 'data-clear-a11y-mask';

/**
 * Input types that never show text a person typed: buttons show their own label, checkboxes and
 * radios only their state, hidden inputs nothing. Every other input type is masked, including
 * types the browser doesn't know (they behave as text fields). Matched exactly as written in the
 * attribute, so an unusual spelling (`type="BUTTON"`) is masked too: masking more is the safe side.
 */
export const UNMASKED_INPUT_TYPES = [
  'button',
  'submit',
  'reset',
  'image',
  'checkbox',
  'radio',
  'hidden',
] as const;

/** True when an `<input>` with this `type` attribute (null when absent) is masked. Pure. */
export function isMaskedInputType(type: string | null | undefined): boolean {
  return !(UNMASKED_INPUT_TYPES as readonly string[]).includes(type ?? '');
}

/**
 * The CSS selector of everything masked as a field on a flow page: inputs that can hold typed
 * text, text areas, selects, editable regions, custom text boxes, and embedded documents (frames,
 * objects), which are masked whole because their text isn't read. Playwright's CSS engine pierces
 * open shadow roots. Pure.
 */
export function maskFieldSelector(): string {
  const input = `input${UNMASKED_INPUT_TYPES.map((t) => `:not([type="${t}"])`).join('')}`;
  return [
    input,
    'textarea',
    'select',
    '[contenteditable]:not([contenteditable="false"])',
    '[role="textbox"]',
    '[role="searchbox"]',
    'iframe',
    'frame',
    'object',
    'embed',
  ].join(', ');
}

/**
 * The page's text as read for masking: elements in document order (open shadow roots before the
 * host's own children) and their text nodes. An element's text is `texts` from `starts[i]` to
 * `ends[i]`, joined. `truncated` is set when the page has more than the limits allow.
 */
export interface TextTree {
  /** For each element: its parent's index, or -1 at the top. */
  parents: number[];
  starts: number[];
  ends: number[];
  /** Text nodes in document order. */
  texts: string[];
  /** For each text node: the index of the element that holds it. */
  owners: number[];
  truncated: boolean;
}

/**
 * The elements to mask for showing a value: each element whose text matches and none of whose
 * child elements' text does (the smallest box that holds the whole value, also when the value is
 * split across child elements), and the element holding each text node that matches on its own
 * (`matches` may accept a text cut short with an ellipsis that its parent's longer text doesn't).
 * Element indexes in document order. Pure.
 *
 * An element whose child already shows the value is not masked itself, so a second copy of the
 * value that starts in the element's own text and ends inside that child shows its first
 * characters. Redaction is a safety net, not a guarantee (ADR 0036, section 4).
 */
export function textMaskTargets(tree: TextTree, matches: (text: string) => boolean): number[] {
  const n = tree.parents.length;
  const children: number[][] = Array.from({ length: n }, () => []);
  const roots: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = tree.parents[i] ?? -1;
    if (p >= 0 && p < i) children[p]?.push(i);
    else roots.push(i);
  }
  const textOf = (i: number) => tree.texts.slice(tree.starts[i] ?? 0, tree.ends[i] ?? 0).join('');
  const out = new Set<number>();
  // An element's text holds each child's, so only children of a matching element can match.
  const stack = roots.filter((r) => matches(textOf(r)));
  while (stack.length) {
    const i = stack.pop() ?? 0;
    const hits = (children[i] ?? []).filter((c) => matches(textOf(c)));
    if (hits.length === 0) out.add(i);
    else stack.push(...hits);
  }
  for (let t = 0; t < tree.texts.length; t++) {
    const owner = tree.owners[t] ?? -1;
    if (owner >= 0 && owner < n && matches(tree.texts[t] ?? '')) out.add(owner);
  }
  return [...out].sort((a, b) => a - b);
}

interface CollectedTree {
  els: Element[];
  tree: TextTree;
}

/**
 * Runs in the page: walks the document (and open shadow roots) without recursion and keeps the
 * elements and text nodes for `textMaskTargets`. Scripts, styles, templates and the head are
 * skipped (never drawn), and so are frames and objects (masked whole). Nothing on the page changes.
 */
function collectTextTree(limits: { maxElements: number; maxChars: number }): CollectedTree {
  const skip = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'HEAD',
    'IFRAME',
    'FRAME',
    'OBJECT',
    'EMBED',
  ]);
  const els: Element[] = [];
  const tree: TextTree = {
    parents: [],
    starts: [],
    ends: [],
    texts: [],
    owners: [],
    truncated: false,
  };
  let chars = 0;
  type Item = { node: Node; parent: number } | { exit: number };
  const stack: Item[] = [{ node: document.documentElement, parent: -1 }];
  while (stack.length) {
    const item = stack.pop() as Item;
    if ('exit' in item) {
      tree.ends[item.exit] = tree.texts.length;
      continue;
    }
    const { node, parent } = item;
    if (node.nodeType === Node.TEXT_NODE) {
      const data = (node as Text).data;
      chars += data.length;
      if (chars > limits.maxChars) {
        tree.truncated = true;
        break;
      }
      tree.texts.push(data);
      tree.owners.push(parent);
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    if (skip.has(el.tagName.toUpperCase())) continue;
    if (els.length >= limits.maxElements) {
      tree.truncated = true;
      break;
    }
    const index = els.length;
    els.push(el);
    tree.parents.push(parent);
    tree.starts.push(tree.texts.length);
    tree.ends.push(tree.texts.length);
    stack.push({ exit: index });
    const kids: Node[] = [];
    if (el.shadowRoot) kids.push(...Array.from(el.shadowRoot.childNodes));
    kids.push(...Array.from(el.childNodes));
    for (let k = kids.length - 1; k >= 0; k--) {
      const kid = kids[k];
      if (kid) stack.push({ node: kid, parent: index });
    }
  }
  return { els, tree };
}

/** Thrown when a mask can't be computed: the screenshot is not taken. */
export class ScreenshotMaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScreenshotMaskError';
  }
}

/** Reads the page's text tree; throws when the page has more than `limits` allow. */
async function readTextTree(
  page: Page,
  limits: { maxElements: number; maxChars: number },
): Promise<{ handle: JSHandle<CollectedTree>; tree: TextTree }> {
  const handle: JSHandle<CollectedTree> = await page.evaluateHandle(collectTextTree, limits);
  try {
    const tree = await handle.evaluate((h) => h.tree);
    if (tree.truncated) {
      throw new ScreenshotMaskError(
        `the page has more than ${limits.maxElements} elements or ${limits.maxChars} characters of text to check`,
      );
    }
    return { handle, tree };
  } catch (err) {
    await handle.dispose().catch(() => undefined);
    throw err;
  }
}

/**
 * Finds what to mask on `page` now: the field selector, plus the elements whose text matches,
 * marked with a one-off attribute value that `cleanup` removes. Throws when the page's text is
 * larger than `limits`. The text is matched here, in Node, so the values never enter the page.
 * `verify` reads the page again after the screenshot: every element that then shows a value must
 * carry the mark, or the screenshot is dropped (text that changed while it was taken).
 */
async function prepareMask(
  page: Page,
  matchesText: (text: string) => boolean,
  limits: { maxElements: number; maxChars: number },
): Promise<PreparedMask> {
  const locators: Locator[] = [page.locator(maskFieldSelector())];
  const { handle, tree } = await readTextTree(page, limits);
  const targets = textMaskTargets(tree, matchesText);
  const args = {
    targets,
    attr: SCREENSHOT_MASK_ATTRIBUTE,
    nonce: randomBytes(8).toString('hex'),
  };
  const verify = async (): Promise<boolean> => {
    const again = await readTextTree(page, limits);
    try {
      const now = textMaskTargets(again.tree, matchesText);
      if (now.length === 0) return true;
      return await again.handle.evaluate(
        (h, a) => a.now.every((i) => h.els[i]?.getAttribute(a.attr) === a.nonce),
        { now, attr: args.attr, nonce: args.nonce },
      );
    } finally {
      await again.handle.dispose().catch(() => undefined);
    }
  };
  if (targets.length === 0) {
    await handle.dispose().catch(() => undefined);
    return { locators, verify, cleanup: async () => undefined };
  }
  try {
    await handle.evaluate((h, a) => {
      for (const i of a.targets) h.els[i]?.setAttribute(a.attr, a.nonce);
    }, args);
  } catch (err) {
    await handle.dispose().catch(() => undefined);
    throw err;
  }
  locators.push(page.locator(`[${SCREENSHOT_MASK_ATTRIBUTE}="${args.nonce}"]`));
  return {
    locators,
    verify,
    cleanup: async () => {
      try {
        await handle.evaluate((h, a) => {
          for (const i of a.targets) {
            const el = h.els[i];
            if (el?.getAttribute(a.attr) === a.nonce) el.removeAttribute(a.attr);
          }
        }, args);
      } finally {
        await handle.dispose().catch(() => undefined);
      }
    },
  };
}

/** `work`, or a `ScreenshotMaskError` once `ms` pass; `late` gets a result that comes after. */
async function withMaskTimeout<T>(
  work: Promise<T>,
  ms: number,
  what: string,
  late?: (value: T) => unknown,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ScreenshotMaskError(`${what} took over ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    if (late) work.then(late).catch(() => undefined);
    throw err instanceof ScreenshotMaskError ? err : new ScreenshotMaskError(String(err));
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ScreenshotMaskingOptions {
  /** True when page text shows a value to hide (the runner passes its redaction set's matcher). */
  matchesText: (text: string) => boolean;
  color?: string;
  timeoutMs?: number;
  limits?: { maxElements: number; maxChars: number };
}

/**
 * Masking for the screenshots of one flow step (`PageContext.screenshotMasking`). It remembers the
 * images taken with the mask, so `maskedArtifactSink` stores only those.
 */
export function createScreenshotMasking(options: ScreenshotMaskingOptions): ScreenshotMasking {
  const masked = new WeakSet<Uint8Array>();
  const timeoutMs = options.timeoutMs ?? SCREENSHOT_MASK_TIMEOUT_MS;
  const limits = options.limits ?? SCREENSHOT_MASK_LIMITS;
  const stats = { masked: 0, failed: 0, dropped: [] as string[] };
  return {
    color: options.color ?? SCREENSHOT_MASK_COLOR,
    stats,
    async prepare(page) {
      const mask = await withMaskTimeout(
        prepareMask(page, options.matchesText, limits),
        timeoutMs,
        'finding what to mask',
        // A mask finished after the timeout still marked the page: take the marks off.
        (m) => m.cleanup(),
      );
      return {
        ...mask,
        verify: () =>
          withMaskTimeout(mask.verify(), timeoutMs, 'checking the mask').catch(() => false),
      };
    },
    vouch(data) {
      masked.add(data);
    },
    isMasked(data) {
      return masked.has(data);
    },
  };
}

/**
 * Takes a screenshot of `page` (default `ctx.page`). On a flow step with masking
 * (`ctx.screenshotMasking`) it adds the mask, and throws `ScreenshotMaskError`, returning nothing,
 * when the mask can't be computed or the page shows a value outside it right after the shot. Everywhere else it is `page.screenshot(options)`. Use it for
 * every screenshot that may be saved as evidence; a capture only measured for its pixels (contrast,
 * focus indicators) uses `page.screenshot` so the mask doesn't change the measurement, and is
 * dropped if it is saved on a flow step.
 */
export async function takeScreenshot(
  ctx: Pick<PageContext, 'page' | 'screenshotMasking'>,
  options: PageScreenshotOptions = {},
  page: Page = ctx.page,
): Promise<Buffer> {
  const masking = ctx.screenshotMasking;
  if (!masking) return page.screenshot(options);
  let mask: PreparedMask;
  try {
    mask = await masking.prepare(page);
  } catch (err) {
    masking.stats.failed++;
    throw err;
  }
  try {
    const png = await page.screenshot({
      ...options,
      mask: [...(options.mask ?? []), ...mask.locators],
      maskColor: masking.color,
    });
    // Text that came to show a value while the screenshot was taken: drop it.
    if (!(await mask.verify())) {
      masking.stats.failed++;
      throw new ScreenshotMaskError(
        'the page changed what it shows while the screenshot was taken',
      );
    }
    masking.vouch(png);
    masking.stats.masked++;
    return png;
  } finally {
    await mask.cleanup().catch(() => undefined);
  }
}

/**
 * Marks `copy` as masked when `source` was taken with the mask: for an engine that saves an image
 * made from a masked capture (a crop, a grayscale copy beside it). Only pixels of `source` may be
 * in `copy`. Does nothing off flow steps.
 */
export function markMaskedCopy(
  ctx: Pick<PageContext, 'screenshotMasking'>,
  source: Uint8Array,
  copy: Uint8Array,
): void {
  const masking = ctx.screenshotMasking;
  if (masking?.isMasked(source)) masking.vouch(copy);
}

/**
 * The artifact sink of a flow step with masking: it stores only images taken with the mask
 * (`takeScreenshot`, `markMaskedCopy`) and drops anything else, returning '' as
 * `nullArtifactSink` does. Each drop is recorded in `masking.stats.dropped` by artifact name.
 */
export function maskedArtifactSink(
  inner: ArtifactSink,
  masking: ScreenshotMasking,
  log?: Logger,
): ArtifactSink {
  return {
    async save(name, data, ext) {
      if (!masking.isMasked(data)) {
        masking.stats.dropped.push(name);
        log?.debug('flow step: artifact not stored, it was not taken with the mask', { name });
        return '';
      }
      return inner.save(name, data, ext);
    },
  };
}
