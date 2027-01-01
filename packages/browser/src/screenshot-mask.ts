import { randomBytes } from 'node:crypto';
import type { CDPSession, JSHandle, Page, PageScreenshotOptions } from 'playwright';
import {
  captureFrozen,
  MaskCleanupError,
  SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS,
  SCREENSHOT_MASK_MAX_NODES,
  type FrozenCapturer,
} from './frozen-capture.js';
import {
  checkMaskedDifference,
  checkMaskedImage,
  compareMaskReads,
  enclosingClip,
  readBoxes,
} from './mask-pixels.js';
import type {
  ArtifactSink,
  Logger,
  MaskedShotRequest,
  PageContext,
  PreparedMask,
  ScreenshotMasking,
} from './types.js';

/**
 * Screenshot masking on recorded-flow steps (ADR 0036, section 4). When a flow typed a value from
 * a placeholder, every screenshot taken on its pages covers, in a solid colour, every form field
 * that could hold typed text, every host of a closed shadow root, and the text of every element
 * that shows one of the values, before the image is cropped or saved. A screenshot whose mask
 * can't be computed is never taken, and the artifact sink of those pages stores only images taken
 * with the mask (`maskedArtifactSink`), so an engine that captures pixels another way (a raw
 * `page.screenshot`, a CDP capture) has them dropped. The capture itself is taken on a frozen
 * page with our own boxes in the top layer (`frozen-capture.ts`), the boxes are read three times,
 * and every masked box must be the mask colour in the decoded image (`mask-pixels.ts`), or the
 * screenshot is dropped (ADR 0035, Amendment 5).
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

/**
 * Most characters of text `textMaskTargets` hands to the matcher for one read of the page. The
 * matcher runs synchronously and a timeout can't interrupt it, so the walk stops itself here and
 * the screenshot isn't taken.
 */
export const SCREENSHOT_MASK_WORK_BUDGET = 2_000_000;

/** Most boxes drawn over text that lies outside its element's own box, per screenshot. */
export const SCREENSHOT_MASK_MAX_BOXES = 500;

/**
 * Most masked elements (fields and marked elements together) boxed and checked in one capture. A
 * page with more gets no screenshots on a flow step: its image couldn't be checked.
 */
export const SCREENSHOT_MASK_MAX_CHECKED_BOXES = 20_000;

/** The attribute that marks, for one screenshot, what is masked besides the fields. */
export const SCREENSHOT_MASK_ATTRIBUTE = 'data-clear-a11y-mask';

/**
 * Input types that never show text a person typed: buttons show their own label (their `value`,
 * which is matched against the values like text), checkboxes and radios only their state, hidden
 * inputs nothing. Every other input type is masked, including types the browser doesn't know
 * (they behave as text fields). In HTML documents `[type=…]` selectors match ignoring ASCII case,
 * so `type="BUTTON"` is a button here too; any other spelling (`type=" checkbox"`) is masked.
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
  return !(UNMASKED_INPUT_TYPES as readonly string[]).includes((type ?? '').toLowerCase());
}

/**
 * The CSS selector of everything masked as a field on a flow page: inputs that can hold typed
 * text, text areas, selects, editable regions, custom text boxes, and embedded documents (frames,
 * objects), which are masked whole because their text isn't read. Playwright's CSS engine pierces
 * open shadow roots; hosts of closed shadow roots are found over CDP and masked whole. Pure.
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
 * `ends[i]`, joined. A button input's `value` and an image's `alt` (shown when it doesn't load)
 * count as text of that element. `truncated` is set when the page has more than the limits allow.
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
 * child elements' text does (the smallest element that holds the whole value, also when the value
 * is split across child elements), and the element holding each text node that matches on its own
 * (`matches` may accept a text cut short with an ellipsis that its parent's longer text doesn't).
 * Element indexes in document order. Throws `ScreenshotMaskError` once more than `budget`
 * characters went to `matches`. Pure.
 *
 * An element whose child already shows the value is not masked itself, so a second copy of the
 * value that starts in the element's own text and ends inside that child shows its first
 * characters. Redaction is a safety net, not a guarantee (ADR 0036, section 4).
 */
export function textMaskTargets(
  tree: TextTree,
  matches: (text: string) => boolean,
  budget = SCREENSHOT_MASK_WORK_BUDGET,
): number[] {
  let spent = 0;
  const test = (text: string) => {
    spent += text.length;
    if (spent > budget) {
      throw new ScreenshotMaskError(`the page's text took over ${budget} characters to check`);
    }
    return matches(text);
  };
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
  const stack = roots.filter((r) => test(textOf(r)));
  while (stack.length) {
    const i = stack.pop() ?? 0;
    const hits = (children[i] ?? []).filter((c) => test(textOf(c)));
    if (hits.length === 0) out.add(i);
    else stack.push(...hits);
  }
  for (let t = 0; t < tree.texts.length; t++) {
    const owner = tree.owners[t] ?? -1;
    if (owner >= 0 && owner < n && test(tree.texts[t] ?? '')) out.add(owner);
  }
  return [...out].sort((a, b) => a - b);
}

interface CollectedTree {
  els: Element[];
  tree: TextTree;
  /** The boxes `maskInPage` drew, while they are on the page. */
  container?: HTMLElement;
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
  const addText = (data: string, owner: number): boolean => {
    chars += data.length;
    if (chars > limits.maxChars) return false;
    tree.texts.push(data);
    tree.owners.push(owner);
    return true;
  };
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
      if (!addText((node as Text).data, parent)) {
        tree.truncated = true;
        break;
      }
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (skip.has(tag)) continue;
    if (els.length >= limits.maxElements) {
      tree.truncated = true;
      break;
    }
    const index = els.length;
    els.push(el);
    tree.parents.push(parent);
    tree.starts.push(tree.texts.length);
    tree.ends.push(tree.texts.length);
    // Text drawn from attributes: a button input's label and an image's alt text (shown when the
    // image doesn't load).
    const type = (el.getAttribute('type') ?? '').toLowerCase();
    let own = '';
    if (tag === 'INPUT' && (type === 'button' || type === 'submit' || type === 'reset')) {
      own = (el as HTMLInputElement).value;
    } else if (tag === 'IMG' || (tag === 'INPUT' && type === 'image')) {
      own = el.getAttribute('alt') ?? '';
    }
    if (own && !addText(own, index)) {
      tree.truncated = true;
      break;
    }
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

interface MaskInPageArgs {
  mode: 'cover' | 'check' | 'uncover';
  /** Element indexes (in the handle's `els`) whose text shows a value. */
  targets: number[];
  attr: string;
  nonce: string;
  color: string;
  maxBoxes: number;
}

/**
 * Runs in the page, on a handle from `collectTextTree`.
 *
 * - `cover`: marks each target (Playwright paints its box) and, for each piece of its text the box
 *   doesn't hold (a `display: contents` element has no box, `nowrap` text can run past it, a child
 *   can be positioned outside it), draws a box of the mask colour over that piece, in one absolutely
 *   positioned container. Each box is measured after it is drawn; a box that didn't land where the
 *   text is (a transformed page) refuses the shot.
 * - `check`: true when every piece of every target's text lies inside a marked box, measured now.
 * - `uncover`: takes the boxes and marks off.
 *
 * The text's pieces are the client rects of a range over the element's contents and over every
 * open shadow root inside it, cut to the document's scroll area (nothing outside it is captured).
 */
function maskInPage(h: CollectedTree, a: MaskInPageArgs): { ok: boolean; reason?: string } {
  const tol = 1;
  const scrollW = document.documentElement.scrollWidth;
  const scrollH = document.documentElement.scrollHeight;
  type Box = { left: number; top: number; right: number; bottom: number };
  /** `r` (viewport coordinates) cut to the document's scroll area, or null when nothing is left. */
  const clipToDocument = (r: Box): Box | null => {
    const left = Math.max(r.left, -window.scrollX);
    const top = Math.max(r.top, -window.scrollY);
    const right = Math.min(r.right, scrollW - window.scrollX);
    const bottom = Math.min(r.bottom, scrollH - window.scrollY);
    return right - left > 0 && bottom - top > 0 ? { left, top, right, bottom } : null;
  };
  const inside = (r: Box, b: Box) =>
    r.left >= b.left - tol &&
    r.top >= b.top - tol &&
    r.right <= b.right + tol &&
    r.bottom <= b.bottom + tol;
  const hasArea = (b: DOMRect) => b.width > 0 && b.height > 0;
  /** The pieces of `el`'s text on screen, or null when its subtree is too large to read. */
  const textRects = (el: Element): Box[] | null => {
    const out: Box[] = [];
    const add = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const q of Array.from(range.getClientRects())) {
        if (q.width <= 0 || q.height <= 0) continue;
        const c = clipToDocument(q);
        if (c) out.push(c);
      }
    };
    add(el);
    const walk: Element[] = [el];
    let seen = 0;
    while (walk.length) {
      if (++seen > 5_000) return null;
      const e = walk.pop() as Element;
      if (e.shadowRoot) {
        add(e.shadowRoot);
        walk.push(...Array.from(e.shadowRoot.children));
      }
      walk.push(...Array.from(e.children));
    }
    return out;
  };
  const setImportant = (el: HTMLElement, styles: Record<string, string>) => {
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v, 'important');
  };

  if (a.mode === 'uncover') {
    h.container?.remove();
    delete h.container;
    for (const i of a.targets) {
      const el = h.els[i];
      if (el?.getAttribute(a.attr) === a.nonce) el.removeAttribute(a.attr);
    }
    return { ok: true };
  }

  if (a.mode === 'check') {
    const boxes: Box[] = [];
    for (const el of h.els) {
      if (el.getAttribute(a.attr) !== a.nonce) continue;
      const b = el.getBoundingClientRect();
      if (hasArea(b)) boxes.push(b);
    }
    for (const i of a.targets) {
      const el = h.els[i];
      if (!el) return { ok: false, reason: 'an element changed' };
      const rects = textRects(el);
      if (!rects) return { ok: false, reason: 'too many elements to check' };
      // Text drawn from an attribute (a button's label, an image's alt) is inside the element's box.
      if (rects.length === 0 && hasArea(el.getBoundingClientRect())) {
        if (el.getAttribute(a.attr) !== a.nonce) return { ok: false, reason: 'not marked' };
      }
      for (const r of rects) {
        if (!boxes.some((b) => inside(r, b))) return { ok: false, reason: 'text outside the mask' };
      }
    }
    return { ok: true };
  }

  // cover
  const pending: { r: Box; m: HTMLElement }[] = [];
  for (const i of a.targets) {
    const el = h.els[i];
    if (!el) return { ok: false, reason: 'an element is gone' };
    el.setAttribute(a.attr, a.nonce);
    const own = el.getBoundingClientRect();
    const rects = textRects(el);
    if (!rects) return { ok: false, reason: 'too many elements to cover' };
    for (const r of rects) {
      if (hasArea(own) && inside(r, own)) continue;
      if (pending.length >= a.maxBoxes) return { ok: false, reason: 'too many boxes to draw' };
      const m = document.createElement('div');
      m.setAttribute(a.attr, a.nonce);
      pending.push({ r, m });
    }
  }
  if (pending.length === 0) return { ok: true };
  const container = document.createElement('div');
  setImportant(container, {
    position: 'absolute',
    display: 'block',
    left: '0px',
    top: '0px',
    width: '0px',
    height: '0px',
    margin: '0px',
    padding: '0px',
    border: '0px',
    overflow: 'visible',
    transform: 'none',
    'pointer-events': 'none',
    'z-index': '2147483647',
  });
  document.documentElement.appendChild(container);
  h.container = container;
  const origin = container.getBoundingClientRect();
  for (const { r, m } of pending) {
    setImportant(m, {
      position: 'absolute',
      display: 'block',
      'box-sizing': 'border-box',
      margin: '0px',
      padding: '0px',
      border: '0px',
      transform: 'none',
      left: `${r.left - origin.left}px`,
      top: `${r.top - origin.top}px`,
      width: `${r.right - r.left}px`,
      height: `${r.bottom - r.top}px`,
      background: a.color,
      opacity: '1',
      visibility: 'visible',
      'pointer-events': 'none',
      // Stays the mask colour when the page renders in forced colors (a contrast theme, or
      // engine-keyboard's forced-colors check), instead of the theme's background colour. Set on
      // our own boxes only, never on page elements that carry the mark.
      'forced-color-adjust': 'none',
    });
    container.appendChild(m);
  }
  for (const { r, m } of pending) {
    if (!inside(r, m.getBoundingClientRect())) {
      return { ok: false, reason: 'a box did not land on the text' };
    }
  }
  return { ok: true };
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

/** The marks on hosts of closed shadow roots for one screenshot (`ScreenshotMaskingOptions`). */
export interface ClosedShadowHostMarks {
  /**
   * True when every host of a closed shadow root on the page now carries the mark and the root
   * still draws nothing outside its host's box.
   */
  verify(): Promise<boolean>;
  cleanup(): Promise<void>;
}

/** Finds and marks every host of a closed shadow root on `page` with `attr="nonce"`. */
export type ClosedShadowHostMarker = (
  page: Page,
  attr: string,
  nonce: string,
) => Promise<ClosedShadowHostMarks>;

interface CdpNode {
  backendNodeId: number;
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
  shadowRootType?: string;
}

/**
 * Runs in the page over CDP, with `this` a closed shadow root: refuses (returns why) when its host
 * is shown with `display: contents`, or when anything the root renders (text, elements, open roots
 * inside it) lies outside the host's own box, such as a dropdown, a tooltip or a fixed toast, or
 * children of a 0×0 host. Rects are cut to the document's scroll area first (nothing outside it is
 * captured). With `mark` it marks the host; without, it checks the host is still marked. Returns
 * 'ok' otherwise.
 */
function closedRootProblem(this: ShadowRoot, attr: string, nonce: string, mark: boolean): string {
  const host = this.host;
  const tol = 1;
  if (getComputedStyle(host).display === 'contents')
    return 'its host is shown with display: contents';
  const own = host.getBoundingClientRect();
  const scrollW = document.documentElement.scrollWidth;
  const scrollH = document.documentElement.scrollHeight;
  const rects: DOMRect[] = [];
  const add = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    rects.push(...Array.from(range.getClientRects()));
  };
  add(this);
  const walk: Element[] = Array.from(this.children);
  let seen = 0;
  while (walk.length) {
    if (++seen > 5_000) return 'it has too many elements to measure';
    const e = walk.pop() as Element;
    rects.push(e.getBoundingClientRect());
    if (e.shadowRoot) {
      add(e.shadowRoot);
      walk.push(...Array.from(e.shadowRoot.children));
    }
    walk.push(...Array.from(e.children));
  }
  for (const q of rects) {
    if (q.width <= 0 || q.height <= 0) continue;
    const left = Math.max(q.left, -window.scrollX);
    const top = Math.max(q.top, -window.scrollY);
    const right = Math.min(q.right, scrollW - window.scrollX);
    const bottom = Math.min(q.bottom, scrollH - window.scrollY);
    if (right - left <= 0 || bottom - top <= 0) continue;
    if (
      left < own.left - tol ||
      top < own.top - tol ||
      right > own.right + tol ||
      bottom > own.bottom + tol
    ) {
      return 'it draws content outside its host';
    }
  }
  if (mark) host.setAttribute(attr, nonce);
  else if (host.getAttribute(attr) !== nonce) return 'its host is not marked';
  return 'ok';
}

/**
 * The default `ClosedShadowHostMarker`: the page's own script can't see into a closed shadow root,
 * and neither can Playwright's selectors, so its fields, frames and text can't be masked one by
 * one. Over CDP (`DOM.getDocument` with `pierce`) each closed root is found and its host marked, so
 * the host is masked whole, as frames are. The root is resolved over CDP and measured
 * (`closedRootProblem`): a host with no box of its own (`display: contents`), or a root that draws
 * anything outside its host's box, refuses the screenshot. `verify` measures every closed root
 * again. Frames' documents are skipped (masked whole). Needs CDP: in other browsers it throws, and
 * the screenshot isn't taken.
 */
export const markClosedShadowHosts: ClosedShadowHostMarker = async (page, attr, nonce) => {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const group = `clear-a11y-mask-${nonce}`;
  const objectIds: string[] = [];
  const problemFn = String(closedRootProblem);
  /** Every closed shadow root on the page. */
  const findRoots = async (): Promise<CdpNode[]> => {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: CdpNode;
    };
    const roots: CdpNode[] = [];
    const stack: CdpNode[] = [root];
    while (stack.length) {
      const node = stack.pop() as CdpNode;
      for (const r of node.shadowRoots ?? []) if (r.shadowRootType === 'closed') roots.push(r);
      stack.push(...(node.children ?? []), ...(node.shadowRoots ?? []));
    }
    return roots;
  };
  /** `closedRootProblem` on one root, resolved into `objectGroup`. */
  const measure = async (root: CdpNode, objectGroup: string, mark: boolean) => {
    const { object } = await cdp.send('DOM.resolveNode', {
      backendNodeId: root.backendNodeId,
      objectGroup,
    });
    if (!object.objectId) throw new ScreenshotMaskError('a closed shadow root could not be read');
    const { result } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: problemFn,
      arguments: [{ value: attr }, { value: nonce }, { value: mark }],
      returnByValue: true,
    });
    return { objectId: object.objectId, problem: result.value as unknown };
  };
  const cleanup = async () => {
    try {
      for (const objectId of objectIds) {
        await cdp
          .send('Runtime.callFunctionOn', {
            objectId,
            functionDeclaration:
              'function (a, n) { const h = this.host; if (h.getAttribute(a) === n) h.removeAttribute(a); }',
            arguments: [{ value: attr }, { value: nonce }],
          })
          .catch(() => undefined);
      }
      await cdp.send('Runtime.releaseObjectGroup', { objectGroup: group }).catch(() => undefined);
    } finally {
      await cdp.detach().catch(() => undefined);
    }
  };
  try {
    for (const root of await findRoots()) {
      const { objectId, problem } = await measure(root, group, true);
      objectIds.push(objectId);
      if (problem !== 'ok') {
        throw new ScreenshotMaskError(`a closed shadow root can't be masked: ${String(problem)}`);
      }
    }
  } catch (err) {
    await cleanup();
    throw err;
  }
  return {
    verify: async () => {
      const checkGroup = `${group}-check`;
      try {
        for (const root of await findRoots()) {
          if ((await measure(root, checkGroup, false)).problem !== 'ok') return false;
        }
        return true;
      } finally {
        await cdp
          .send('Runtime.releaseObjectGroup', { objectGroup: checkGroup })
          .catch(() => undefined);
      }
    },
    cleanup,
  };
};

/**
 * Finds what to mask on `page` now and marks it for one screenshot: the field selector; the hosts of
 * closed shadow roots (`closedHosts`); the elements whose text matches, with boxes of the mask
 * colour over any part of their text their own box doesn't hold (`maskInPage`). Throws, leaving
 * nothing on the page, when any of it can't be done. The text is matched here, in Node, so the
 * values never enter the page. `verify` reads the page again after the screenshot: every piece of
 * text that then shows a value must lie inside a marked box, and every closed host must be marked,
 * or the screenshot is dropped. `capture` takes the shot on a frozen page (`FrozenCapturer`), and
 * refuses it when the three reads of the masked boxes disagree or a box isn't the mask colour in
 * the image.
 */
async function prepareMask(
  page: Page,
  matchesText: (text: string) => boolean,
  limits: { maxElements: number; maxChars: number },
  color: string,
  closedHosts: ClosedShadowHostMarker,
  frozen: FrozenCapturer,
  captureTimeoutMs: number,
): Promise<PreparedMask> {
  const nonce = randomBytes(8).toString('hex');
  const attr = SCREENSHOT_MASK_ATTRIBUTE;
  const base = { attr, nonce, color, maxBoxes: SCREENSHOT_MASK_MAX_BOXES };
  const { handle, tree } = await readTextTree(page, limits);
  let targets: number[] = [];
  let hosts: ClosedShadowHostMarks | undefined;
  const cleanup = async () => {
    try {
      await handle
        .evaluate(maskInPage, { ...base, mode: 'uncover' as const, targets })
        .catch(() => undefined);
      await hosts?.cleanup().catch(() => undefined);
    } finally {
      await handle.dispose().catch(() => undefined);
    }
  };
  try {
    targets = textMaskTargets(tree, matchesText);
    if (targets.length) {
      const covered = await handle.evaluate(maskInPage, {
        ...base,
        mode: 'cover' as const,
        targets,
      });
      if (!covered.ok) {
        throw new ScreenshotMaskError(
          `the text showing a value can't be masked: ${covered.reason}`,
        );
      }
    }
    hosts = await closedHosts(page, attr, nonce);
  } catch (err) {
    await cleanup();
    throw err;
  }
  const verify = async (): Promise<boolean> => {
    if (hosts && !(await hosts.verify())) return false;
    const again = await readTextTree(page, limits);
    try {
      const now = textMaskTargets(again.tree, matchesText);
      if (now.length === 0) return true;
      const checked = await again.handle.evaluate(maskInPage, {
        ...base,
        mode: 'check' as const,
        targets: now,
      });
      return checked.ok;
    } finally {
      await again.handle.dispose().catch(() => undefined);
    }
  };
  const capture = async (shot: MaskedShotRequest): Promise<Buffer> => {
    const result = await frozen(page, {
      attr,
      nonce,
      color,
      fieldSelector: maskFieldSelector(),
      ...(shot.clip ? { clip: shot.clip } : {}),
      scale: shot.scale ?? 'device',
      maxBoxes: SCREENSHOT_MASK_MAX_CHECKED_BOXES,
      maxNodes: SCREENSHOT_MASK_MAX_NODES,
      timeoutMs: captureTimeoutMs,
    });
    // A box that moved, appeared or went away on the frozen page: the drawn boxes and the image
    // can't be trusted to match.
    const moved = compareMaskReads([result.drawn, ...result.reads]);
    if (moved) throw new ScreenshotMaskError(moved);
    const boxes = readBoxes(...result.reads);
    const pixels = checkMaskedImage(result.png, result.area, boxes, color);
    if (!pixels.ok) {
      throw new ScreenshotMaskError(
        `a masked area is not painted in the captured image: ${pixels.reason}`,
      );
    }
    // Every pixel outside the boxes is painted over or unchanged when the masked content is
    // hidden; a copy of a value a filter, reflection, shadow or backdrop filter draws elsewhere
    // changes (ADR 0035, Amendment 5).
    const verified = checkMaskedDifference(
      result.png,
      result.hidden,
      result.plains,
      result.area,
      boxes,
      readBoxes(result.fills),
      color,
    );
    if (!verified.ok) throw new ScreenshotMaskError(verified.reason);
    return verified.png;
  };
  return { verify, capture, cleanup };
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
  /** Marks hosts of closed shadow roots. Default `markClosedShadowHosts` (CDP, Chromium only). */
  closedShadowHosts?: ClosedShadowHostMarker;
  /** Takes the masked capture on a frozen page. Default `captureFrozen` (CDP, Chromium only). */
  frozenCapture?: FrozenCapturer;
  /** Time allowed for one frozen capture. Default `SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS`. */
  captureTimeoutMs?: number;
  /**
   * Time a frozen capture that ran past its backstop gets to clean up the page (put styles back,
   * remove the layer, unfreeze). Default `SCREENSHOT_MASK_CLEANUP_MS`.
   */
  cleanupTimeoutMs?: number;
}

/**
 * Time a frozen capture that ran past its backstop gets to clean up the page. Past it the page is
 * treated as still frozen or hidden, and no more screenshots are taken on it for the step.
 */
export const SCREENSHOT_MASK_CLEANUP_MS = 10_000;

/** True once `work` settles, or false after `ms`. */
async function settles(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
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
  const color = options.color ?? SCREENSHOT_MASK_COLOR;
  const closedHosts = options.closedShadowHosts ?? markClosedShadowHosts;
  const frozen = options.frozenCapture ?? captureFrozen;
  const captureTimeoutMs = options.captureTimeoutMs ?? SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS;
  const cleanupTimeoutMs = options.cleanupTimeoutMs ?? SCREENSHOT_MASK_CLEANUP_MS;
  // Pages a frozen capture may have left frozen or hidden.
  const unusable = new WeakSet<Page>();
  return {
    color,
    stats,
    async prepare(page) {
      if (unusable.has(page)) {
        throw new ScreenshotMaskError(
          'an earlier masked capture on this page did not finish cleaning up, so no more screenshots are taken on it',
        );
      }
      const mask = await withMaskTimeout(
        prepareMask(
          page,
          options.matchesText,
          limits,
          color,
          closedHosts,
          frozen,
          captureTimeoutMs,
        ),
        timeoutMs,
        'finding what to mask',
        // A mask finished after the timeout still marked the page: take the marks off.
        (m) => m.cleanup(),
      );
      return {
        ...mask,
        verify: () =>
          withMaskTimeout(mask.verify(), timeoutMs, 'checking the mask').catch(() => false),
        // The capturer stops itself and unfreezes the page at `captureTimeoutMs`; this is a
        // backstop. A capture that stalls past it, or whose clean-up failed, leaves a page that
        // may still be frozen or hidden: no more screenshots are taken on it for the step, and
        // nothing else (the check after the shot) goes on until the clean-up is done or given up.
        capture: async (shot) => {
          const running = mask.capture(shot);
          let finished = false;
          running.then(
            () => {
              finished = true;
            },
            (err: unknown) => {
              finished = true;
              if (err instanceof MaskCleanupError) unusable.add(page);
            },
          );
          try {
            return await withMaskTimeout(running, captureTimeoutMs + 2_000, 'the masked capture');
          } catch (err) {
            if (!finished) {
              unusable.add(page);
              await settles(running, cleanupTimeoutMs);
            }
            throw err;
          }
        },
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
 * (`ctx.screenshotMasking`) it takes the capture on a frozen page with the mask drawn in the top
 * layer (`ScreenshotMasking.prepare`, `PreparedMask.capture`), and throws `ScreenshotMaskError`,
 * returning nothing, when the mask can't be computed, the masked boxes moved during the capture, a
 * masked box isn't the mask colour in the captured image, or the page shows a value outside the
 * mask right after the shot. Only `clip` and `scale` are used there (the page is frozen instead of
 * `animations`, and a caret is inside a masked field); `type` other than PNG, `path`, `quality`,
 * `mask`, `style` and `omitBackground` are refused. There a full-page capture with a `clip` is
 * taken from the viewport instead: the window is scrolled so the clip is in view and put back
 * afterwards. A full-page capture without a clip, or a clip larger than the viewport, isn't taken.
 * Everywhere else it is `page.screenshot(options)`. Use it for every screenshot that may be saved
 * as evidence; a capture only measured for its pixels (contrast,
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
  let restore: ScrollPoint | undefined;
  try {
    // The image is decoded to check the mask in it (ADR 0035, Amendment 5); only PNG is. A file
    // written to `path` would exist before the check could drop the image, and `quality` is for
    // JPEG only. Extra masks, styles and a transparent background aren't drawn by the frozen
    // capture, so they are refused rather than ignored.
    if (options.type !== undefined && options.type !== 'png') {
      throw new ScreenshotMaskError('only PNG screenshots are taken on a masked flow step');
    }
    if (options.path !== undefined || options.quality !== undefined) {
      throw new ScreenshotMaskError(
        'screenshots with a path or a quality are not taken on a masked flow step',
      );
    }
    if (options.mask?.length || options.style !== undefined || options.omitBackground) {
      throw new ScreenshotMaskError(
        'screenshots with extra masks, a style or no background are not taken on a masked flow step',
      );
    }
    let shot = options;
    if (options.fullPage) {
      // Chromium lays the page out again for a full-page capture, so fixed, sticky and vh-sized
      // content can move away from masks measured before it. On a masked step the area is
      // scrolled into view and captured from the viewport, in the layout the masks are measured in.
      if (!options.clip) {
        throw new ScreenshotMaskError('full-page screenshots are not taken on a masked flow step');
      }
      const before = await page.evaluate(() => ({
        x: window.scrollX,
        y: window.scrollY,
        width: window.visualViewport?.width ?? window.innerWidth,
        height: window.visualViewport?.height ?? window.innerHeight,
      }));
      restore = { x: before.x, y: before.y };
      const now = await scrollPageTo(page, scrollToShow(options.clip, before));
      const clip = viewportClip(options.clip, now, before);
      if (!clip) {
        throw new ScreenshotMaskError('the area is larger than the viewport on a masked flow step');
      }
      const { fullPage: _fullPage, ...rest } = options;
      shot = { ...rest, clip };
    }
    // Whole CSS pixels, so the captured area and the boxes placed in it agree to the pixel.
    if (shot.clip) shot = { ...shot, clip: enclosingClip(shot.clip) };
    const mask = await masking.prepare(page);
    try {
      // On a frozen page, with the boxes read before and after and checked in the image
      // (ADR 0035, Amendment 5).
      const png = await mask.capture({
        ...(shot.clip ? { clip: shot.clip } : {}),
        ...(shot.scale ? { scale: shot.scale } : {}),
      });
      // Text that came to show a value while the screenshot was taken: drop it.
      if (!(await mask.verify())) {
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
  } catch (err) {
    if (err instanceof ScreenshotMaskError) masking.stats.failed++;
    throw err;
  } finally {
    if (restore) await scrollPageTo(page, restore).catch(() => undefined);
  }
}

/** A scroll position, in CSS px. */
export interface ScrollPoint {
  x: number;
  y: number;
}

/** Scrolls the window at once (ignoring `scroll-behavior: smooth`) and returns where it ended. */
async function scrollPageTo(page: Page, to: ScrollPoint): Promise<ScrollPoint> {
  return page.evaluate((p) => {
    window.scrollTo({ left: p.x, top: p.y, behavior: 'instant' });
    return { x: window.scrollX, y: window.scrollY };
  }, to);
}

/**
 * Where to scroll so `clip` (page coordinates) sits in the middle of a viewport of `view`'s size,
 * never above or left of the page's start. Pure.
 */
export function scrollToShow(
  clip: { x: number; y: number; width: number; height: number },
  view: { width: number; height: number },
): ScrollPoint {
  return {
    x: Math.max(0, Math.floor(clip.x - (view.width - clip.width) / 2)),
    y: Math.max(0, Math.floor(clip.y - (view.height - clip.height) / 2)),
  };
}

/**
 * `clip` (page coordinates) in viewport coordinates once the window is scrolled to `scroll`, or
 * undefined when it doesn't lie whole inside a viewport of `view`'s size (half a pixel of rounding
 * is allowed, then cut off). Pure.
 */
export function viewportClip(
  clip: { x: number; y: number; width: number; height: number },
  scroll: ScrollPoint,
  view: { width: number; height: number },
): { x: number; y: number; width: number; height: number } | undefined {
  const tol = 0.5;
  const x = clip.x - scroll.x;
  const y = clip.y - scroll.y;
  if (x < -tol || y < -tol || x + clip.width > view.width + tol) return undefined;
  if (y + clip.height > view.height + tol) return undefined;
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const width = Math.min(x + clip.width, view.width) - left;
  const height = Math.min(y + clip.height, view.height) - top;
  return width > 0 && height > 0 ? { x: left, y: top, width, height } : undefined;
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
