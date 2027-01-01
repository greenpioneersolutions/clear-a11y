import { createHash, randomUUID } from 'node:crypto';
import type { CDPSession, Locator, Page } from '@clear-a11y/browser';

/**
 * The check a replay makes before it clicks a flow step's target (ADR 0035, Amendment 6): the
 * point it is about to click must land on the target itself, not on another control inside it
 * (a nested "Delete" button that text spacing moved under the point) or over it.
 *
 * Everything that decides is measured outside the page's own JavaScript, which the page can
 * change:
 * - the point comes from Playwright's box for the target (`boundingBox`, read by the browser);
 * - the element at the point comes from the browser's hit test over the DevTools protocol
 *   (`DOM.getNodeForLocation`), which reaches into closed shadow roots;
 * - the walk from that element up to the target runs in an isolated world (`Page.createIsolatedWorld`),
 *   whose built-ins the page can't replace; the target is found there by a random attribute put on
 *   it for the check and taken off after;
 * - elements between the hit and the target are asked about over the protocol too: a shadow root
 *   (even a closed one: a `<button>` in it wrapping a `<slot>` gets clicks on slotted content)
 *   makes them a control; their click listeners' signatures, and the target's, are recorded on the
 *   live run (which clicks them, as a plain click would) and, on a text spacing replay, must each
 *   have been recorded at the same place;
 * - the pointer moves onto the point first, what hovering starts is waited for, and the whole
 *   check runs again (a `:hover` rule can reveal or move a nested action); only when it passes
 *   at the same point do the button press and release follow, with no further move. No offset
 *   for Playwright to work out and no `force`;
 * - a text spacing replay (`expect`) clicks only the element the live run's click landed on
 *   (`ClickLeaf`, a path from the target), so a listener on the document sees the same event target
 *   as on the live run and the spacing can't move the click onto another nested element.
 * No input is sent before the check passes: actionability is waited for with element states, not a
 * trial click (a trial click sends real mouse events the page can see).
 *
 * It needs Chromium's DevTools protocol. In another browser the step fails, with a reason.
 */

/**
 * What counts as a control of its own inside or over a flow step's target: a click that lands on
 * one of these (other than the target) would press it, not the target. Frames and embedded
 * objects count too: what they hold can't be seen from the page. An element that only has click
 * listeners (`onclick` or `addEventListener`) isn't in the list: a plain click on the live run
 * clicks it too, so the live run clicks it and records its listeners (`ClickLeaf.heard`), and a
 * text spacing replay lets through only the listeners the live run heard on the same element
 * (`controlBetween`). A listener on the document or another ancestor (delegated events, as in
 * React) can't be tied to a nested element: text spacing replays guard against it by clicking the
 * live run's element (`ClickLeaf`). Passed to in-page code.
 */
export const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'area[href]',
  'input',
  'select',
  'textarea',
  'summary',
  'iframe',
  'frame',
  'object',
  'embed',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[tabindex]',
  '[contenteditable]:not([contenteditable="false"])',
  // Media with the browser's own controls: their user-agent shadow root holds real buttons.
  'video[controls]',
  'audio[controls]',
].join(', ');

/** The attribute the target carries while it is checked. */
export const CLICK_CHECK_ATTR = 'data-clear-a11y-click-check';

/**
 * A whole-pixel point in the viewport (CSS pixels) where the browser's hit test ran, and whether
 * `startNode`'s bounds apply (`bounded`: on text spacing replays, which decline past them).
 */
export interface HitPoint {
  x: number;
  y: number;
  bounded: boolean;
}

/** Why the walk refused a point (`walkFromHit`), or `true` when the point is on the target. */
export type WalkResult = true | 'nested' | 'outside' | 'shadow' | 'moved' | 'unknown';

/**
 * Runs in an isolated world: the element a hit node stands for. A text node stands for its parent.
 * A pseudo-element (`::before`, `::after`), which DevTools resolves to an element that isn't among
 * its parent's children, stands for the element it belongs to: that element is the click's event
 * target. Sent with the functions that use it (`inPage`).
 */
export function ownElement(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentNode;
  if (!(el instanceof Element)) return null;
  const parent = el.parentNode;
  if (parent instanceof Element || parent instanceof ShadowRoot) {
    if (!Array.prototype.includes.call(parent.children, el)) {
      return parent instanceof Element ? parent : null;
    }
  }
  return el;
}

/**
 * Runs in an isolated world: where the click's event path starts, for the node the browser's hit
 * test found at `view` (viewport pixels). DevTools reports text that an open shadow root's
 * `<slot>` takes as its light-DOM parent, the host; when the point is on one of the host's own
 * text nodes that a slot takes, the path starts at that slot (as the event's does). Otherwise the
 * hit's own element (`ownElement`). Every text child is looked at. On a text spacing replay
 * (`view.bounded`) a host with more than 20,000 children or 1,000 text children gives `'unknown'`
 * (the check declines) rather than a guess; on a live click the path then starts at the host.
 * Text slotted into a closed root can't be seen here: `checkPoint` declines such a host on text
 * spacing replays. Sent with the functions that use it (`inPage`).
 */
export function startNode(hit: Node, view: HitPoint): Element | null | 'unknown' {
  const el = ownElement(hit);
  if (!el || !el.shadowRoot) return el;
  const children = el.childNodes;
  // Past the bound: a text spacing replay declines; a live click starts at the host, as a plain
  // click's check would have.
  const past = (): Element | 'unknown' => (view.bounded ? 'unknown' : el);
  if (children.length > 20_000) return past();
  let texts = 0;
  for (const child of Array.from(children)) {
    if (child.nodeType !== 3) continue;
    if (++texts > 1_000) return past();
    const slot = (child as Text).assignedSlot;
    if (!slot) continue;
    const range = document.createRange();
    range.selectNodeContents(child);
    for (const r of Array.from(range.getClientRects())) {
      if (view.x >= r.left && view.x < r.right && view.y >= r.top && view.y < r.bottom) return slot;
    }
  }
  return el;
}

/**
 * Runs in an isolated world: the next node up a click's event path: a slotted node's `<slot>`
 * (when its shadow root is open), a shadow root's host, or the parent. Sent with the functions
 * that use it (`inPage`).
 */
export function flatParent(node: Node): Node | null {
  const slot = node instanceof Element || node instanceof Text ? node.assignedSlot : null;
  if (slot) return slot;
  return node instanceof ShadowRoot ? node.host : node.parentNode;
}

/**
 * Runs in an isolated world (`inPage`), on the node the browser's hit test found (`this`) at
 * `view`. Walks up the click's event path from where it starts (`startNode`: through `<slot>`s,
 * parents, and from a shadow root to its host) to `target`, compared by identity. The point is on
 * the target when the walk reaches it without passing: a control (`interactive`), a label whose
 * control isn't the target, or a shadow host other than the target (the point is inside someone
 * else's shadow tree, open or closed, whose controls the walk can't judge). When the target is a
 * label, the control it labels counts as the target; when the point isn't inside the target, it
 * still counts if it is inside one of the target's labels with nothing of the above between.
 * Shadow roots on the elements between (closed ones included) and their listeners are checked from
 * Node afterwards (`elementsBeforeStop`).
 */
export function walkFromHit(
  this: Node,
  target: Element,
  interactive: string,
  view: HitPoint,
): WalkResult {
  // The elements on the event path, with the shadow hosts crossed on the way.
  const chain: { el: Element; crossed: boolean }[] = [];
  const start = startNode(this, view);
  if (start === 'unknown') return 'unknown';
  let node: Node | null = start;
  let crossed = false;
  for (let depth = 0; node && depth < 5_000; depth++) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      crossed = true;
      continue;
    }
    if (!(node instanceof Element)) break;
    chain.push({ el: node, crossed });
    crossed = false;
    node = flatParent(node);
  }
  // What stands between the hit and `stop` on the chain (`stop` itself doesn't count, and may hold
  // the hit in its own shadow tree).
  const between = (stop: Element): 'nested' | 'shadow' | undefined => {
    for (const { el, crossed: fromShadow } of chain) {
      if (el === stop) return undefined;
      if (fromShadow) return 'shadow';
      if (el.matches(interactive)) {
        if (stop instanceof HTMLLabelElement && stop.control === el) continue;
        return 'nested';
      }
      if (el instanceof HTMLLabelElement && el.control && el.control !== target) return 'nested';
    }
    return undefined;
  };
  if (chain.some((c) => c.el === target)) return between(target) ?? true;
  for (const { el } of chain) {
    if (el instanceof HTMLLabelElement && el.control === target) return between(el) ?? true;
  }
  return 'outside';
}

/**
 * Runs in an isolated world (`inPage`), on the hit node (`this`) at `view`, after `walkFromHit`
 * passed: the elements on the event path from where it starts up to (not including) where the
 * walk stopped (`target`, or the target's label), or null when there are more than `max`. Node
 * then asks the browser about each: a shadow root, even a closed one the walk can't see (a
 * `<button>` in it wrapping a `<slot>` gets the click for slotted content), or a click listener.
 */
export function elementsBeforeStop(
  this: Node,
  target: Element,
  max: number,
  view: HitPoint,
): Element[] | null {
  const chain: Element[] = [];
  const start = startNode(this, view);
  if (start === 'unknown') return null;
  let node: Node | null = start;
  for (let depth = 0; node && depth < 5_000; depth++) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      continue;
    }
    if (!(node instanceof Element)) break;
    chain.push(node);
    node = flatParent(node);
  }
  let at = chain.indexOf(target);
  if (at < 0) at = chain.findIndex((e) => e instanceof HTMLLabelElement && e.control === target);
  if (at < 0 || at > max) return null;
  return chain.slice(0, at);
}

/**
 * One step down from a target (or its label) to the element a click landed on: into its open
 * shadow root; to its child element number `index` (counting elements only); or, from a `<slot>`,
 * to the element number `slotted` it takes (`assignedElements`). An element step's local name must
 * be `tag`, and after hovering its `fingerprint` must be `print`.
 */
export type ClickLeafStep =
  | { shadow: true }
  | { index: number; tag: string; print: string }
  | { slotted: number; tag: string; print: string };

/**
 * The element a click landed on, as a path from the target (ADR 0035, Amendment 6). The live run
 * records it for each click, after hovering; the text spacing replays must click that same
 * element, so a listener on the document (delegated events, as in React) sees the same event
 * target as on the live run. An empty path is the target itself. `label` starts from the target's
 * label number `label` (`labels`) instead, for a click on a label of the target. `at` is where in
 * the element's box the live click landed (fractions of its width and height), tried first. Page
 * structure and hashes only: never logged or reported.
 */
export interface ClickLeaf {
  label?: number;
  path: readonly ClickLeafStep[];
  at?: { x: number; y: number };
  /**
   * The elements between the clicked element and the target that had click-type listeners of
   * their own on the live run (`at`: 0 is the clicked element, counting up the event path), with
   * those listeners' signatures (`listenerSignature`: type, capture, place in the script and a hash
   * of the handler's code; sorted, repeats kept). A text spacing replay lets an element's listeners
   * through only when each signature was heard there on the live run, as often.
   */
  heard?: readonly { at: number; sigs: readonly string[] }[];
  /** The target's own click-type listener signatures on the live run, compared the same way. */
  own?: readonly string[];
  /**
   * A hash of the target's own `title`, `aria-*` and `data-*` attributes (`targetPrint`), compared
   * after hovering like the path's fingerprints: a delegated listener can read them.
   */
  self?: string;
}

/** Longest path recorded for a click's element; a deeper one isn't recorded (and can't be followed). */
export const MAX_LEAF_DEPTH = 32;

/**
 * Runs in an isolated world: a short hash (FNV-1a, 32 bits) of what identifies an element in a path
 * step: its tag, id, class, role, `title`, `aria-*` and `data-*` attributes, `href`, and its text: all of it
 * for the element the click landed on (`full`), only its own text nodes for the steps above it (so
 * a countdown elsewhere in a card doesn't change them). A re-render that puts another element
 * (another action) at the same position changes it. Never logged or reported. Sent with the
 * functions that use it (`inPage`).
 */
export function fingerprint(el: Element, full: boolean): string {
  const parts = [
    el.localName,
    el.id,
    el.getAttribute('class') ?? '',
    el.getAttribute('role') ?? '',
    el.getAttribute('href') ?? '',
    el.getAttribute('title') ?? '',
  ];
  const names = Array.from(el.attributes, (a) => a.name).sort();
  for (const name of names) {
    // Our own marks, and tag managers' per-visit stamps (`data-gtm-vis-*` timestamps).
    if (name.startsWith('data-clear-a11y') || name.startsWith('data-gtm-')) continue;
    if (name.startsWith('aria-') || name.startsWith('data-')) {
      parts.push(`${name}=${el.getAttribute(name) ?? ''}`);
    }
  }
  const text = full
    ? (el.textContent ?? '').slice(0, 20_000)
    : Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent ?? '')
        .join(' ')
        .slice(0, 20_000);
  parts.push(text.replace(/\s+/g, ' ').trim());
  const all = parts.join('\u0000');
  let hash = 0x811c9dc5;
  for (let i = 0; i < all.length; i++) {
    hash ^= all.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Runs in an isolated world: a short hash (FNV-1a, 32 bits) of the target's own `title`, `aria-*`
 * and `data-*` attributes (not our marks or tag managers' stamps), which a delegated listener can
 * read to pick its action. No text and no class: a countdown or a hover class inside a card
 * mustn't change it. Never logged or reported. Sent with the functions that use it (`inPage`).
 */
export function targetPrint(el: Element): string {
  const parts = [el.getAttribute('title') ?? ''];
  for (const name of Array.from(el.attributes, (a) => a.name).sort()) {
    if (name.startsWith('data-clear-a11y') || name.startsWith('data-gtm-')) continue;
    if (name.startsWith('aria-') || name.startsWith('data-')) {
      parts.push(`${name}=${el.getAttribute(name) ?? ''}`);
    }
  }
  const all = parts.join('\u0000');
  let hash = 0x811c9dc5;
  for (let i = 0; i < all.length; i++) {
    hash ^= all.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** The helpers the in-page functions below use, as source text. */
const PAGE_HELPERS = (
  [
    ['ownElement', ownElement],
    ['startNode', startNode],
    ['flatParent', flatParent],
    ['fingerprint', fingerprint],
    ['targetPrint', targetPrint],
  ] as const
)
  .map(([name, f]) => `const ${name} = ${f.toString()};`)
  .join('\n');

/** `fn` as a function declaration to send, with the page helpers defined for it. */
function inPage(fn: { toString(): string }): string {
  return `function (...args) {\n${PAGE_HELPERS}\nreturn (${fn.toString()}).apply(this, args);\n}`;
}

/**
 * Runs in an isolated world (`inPage`), on the hit node (`this`) at `view` (viewport pixels), after
 * the walk passed: the path from the target (or the target's label, as `walkFromHit` stops) down
 * to where the event path starts (`startNode`), with each element step's `fingerprint`, and where
 * in that element's box `view` is. Null when it is deeper than `max` or can't be written as a path.
 */
export function leafPath(
  this: Node,
  target: Element,
  max: number,
  view: HitPoint,
): ClickLeaf | null {
  const start = startNode(this, view);
  if (start === 'unknown') return null;
  const leaf = start;
  let node: Node | null = leaf;
  const up: ClickLeafStep[] = [];
  // The target first, as `walkFromHit` decides: only when it isn't on the chain, its label.
  let onChain = false;
  for (let n: Node | null = node, d = 0; n && d < 5_000; d++) {
    if (n === target) onChain = true;
    n = flatParent(n);
  }
  const at = (): { x: number; y: number } | undefined => {
    const r = leaf?.getBoundingClientRect();
    if (!r || !(r.width > 0) || !(r.height > 0)) return undefined;
    const frac = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    return { x: frac((view.x - r.left) / r.width), y: frac((view.y - r.top) / r.height) };
  };
  const done = (label?: number): ClickLeaf => {
    const where = at();
    return {
      ...(label !== undefined ? { label } : {}),
      path: up.reverse(),
      ...(where ? { at: where } : {}),
      self: targetPrint(target),
    };
  };
  while (node && up.length <= max) {
    if (node === target) return done();
    if (!onChain && node instanceof HTMLLabelElement && node.control === target) {
      const labels = Array.from((target as HTMLInputElement).labels ?? []);
      const index = labels.indexOf(node);
      return index < 0 ? null : done(index);
    }
    if (!(node instanceof Element)) return null;
    // The element the click landed on gets its whole text hashed, the steps above their own.
    const print = fingerprint(node, up.length === 0);
    const slot = node.assignedSlot;
    if (slot) {
      const slotted = slot.assignedElements().indexOf(node);
      if (slotted < 0) return null;
      up.push({ slotted, tag: node.localName, print });
      node = slot;
      continue;
    }
    const parent: Node | null = node.parentNode;
    if (!(parent instanceof Element) && !(parent instanceof ShadowRoot)) return null;
    const index = Array.prototype.indexOf.call(parent.children, node);
    if (index < 0) return null;
    up.push({ index, tag: node.localName, print });
    if (parent instanceof ShadowRoot) {
      up.push({ shadow: true });
      node = parent.host;
    } else node = parent;
  }
  return null;
}

/**
 * Runs in an isolated world (`inPage`), on the pinned target (`this`): the element at `leaf`'s
 * path, or null when any step is missing or has another tag, or (`strict`, after hovering, the
 * check that lets the press through) another `fingerprint`. Before hovering only the structure is
 * compared, since hovering can change an element's text or attributes on its own.
 */
export function findLeaf(this: Element, leaf: ClickLeaf, strict: boolean): Element | null {
  const follow = (target: Element): Element | null => {
    if (strict && leaf.self !== undefined && targetPrint(target) !== leaf.self) return null;
    let at: Element | ShadowRoot | null = target;
    if (leaf.label !== undefined) {
      at = Array.from((target as HTMLInputElement).labels ?? [])[leaf.label] ?? null;
    }
    const last = leaf.path.length - 1;
    for (const [i, step] of leaf.path.entries()) {
      if (!at) return null;
      if ('shadow' in step) {
        at = at instanceof Element ? at.shadowRoot : null;
        continue;
      }
      const next: Element | undefined =
        'slotted' in step
          ? at instanceof HTMLSlotElement
            ? at.assignedElements()[step.slotted]
            : undefined
          : at.children[step.index];
      if (!next || next.localName !== step.tag) return null;
      if (strict && fingerprint(next, i === last) !== step.print) return null;
      at = next;
    }
    return at instanceof Element ? at : null;
  };
  return follow(this);
}

/**
 * Runs in an isolated world (`inPage`), on the hit node (`this`) at `view`: whether the event path
 * starts at `leaf` (`startNode`).
 */
function isLeaf(this: Node, leaf: Element, view: HitPoint): boolean {
  return startNode(this, view) === leaf;
}

/** Most elements between the hit and the target that are asked about shadow roots and listeners. */
const MAX_BETWEEN = 40;

/** Event types whose listeners make an element between the hit and the target a control. */
const CLICK_LISTENER_TYPES = new Set([
  'click',
  'dblclick',
  'auxclick',
  'mousedown',
  'mouseup',
  'pointerdown',
  'pointerup',
  // What a click also fires on the way: the legacy activation event, and the text selection a
  // press starts. Touch events are left out (mouse input never fires them), and so are hover and
  // focus listeners (tooltips), which a click doesn't act through.
  'DOMActivate',
  'selectstart',
]);

/** A box from Playwright (`boundingBox`), in the viewport, in CSS pixels. */
export interface ClickBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Most of the target's boxes whose centres are tried. */
const MAX_QUADS = 3;

/** The centres of the first `MAX_QUADS` boxes (`DOM.getContentQuads`). Pure. */
function quadCentres(quads: readonly (readonly number[])[]): { x: number; y: number }[] {
  const centres: { x: number; y: number }[] = [];
  for (const q of quads.slice(0, MAX_QUADS)) {
    if (q.length !== 8 || !q.every(finite)) continue;
    const xs = [q[0], q[2], q[4], q[6]] as number[];
    const ys = [q[1], q[3], q[5], q[7]] as number[];
    centres.push({ x: xs.reduce((a, b) => a + b, 0) / 4, y: ys.reduce((a, b) => a + b, 0) / 4 });
  }
  return centres;
}

const usableBox = (box: ClickBox | null): box is ClickBox =>
  box !== null &&
  [box.x, box.y, box.width, box.height].every(finite) &&
  box.width >= 1 &&
  box.height >= 1;

const inside = (box: ClickBox, x: number, y: number): boolean =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

/** `points` as whole pixels inside `box`, every `clip` box and the viewport, once each. Pure. */
function keepPoints(
  points: readonly { x: number; y: number }[],
  box: ClickBox,
  clips: readonly ClickBox[],
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const c of points) {
    const x = Math.floor(c.x);
    const y = Math.floor(c.y);
    const inView = x >= 0 && y >= 0 && x < viewport.width && y < viewport.height;
    if (!inView || !inside(box, x, y) || !clips.every((b) => inside(b, x, y))) continue;
    if (!out.some((p) => p.x === x && p.y === y)) out.push({ x, y });
  }
  return out;
}

/**
 * The whole CSS pixels to try clicking, in order: the centre of each of the target's first boxes
 * (`quads`, from the browser's `DOM.getContentQuads`: the first is where Playwright itself clicks;
 * an inline target that wraps has one per line), then the centre of its bounding box. Only points
 * inside the bounding box and the viewport are kept. The browser's hit test takes whole pixels,
 * so the click goes to the same whole pixel. Pure.
 */
export function candidatePoints(
  quads: readonly (readonly number[])[],
  box: ClickBox | null,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  if (!usableBox(box)) return [];
  const centres = [...quadCentres(quads), { x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  return keepPoints(centres, box, [], viewport);
}

/**
 * The whole CSS pixels to try on the element the live run clicked (a text spacing replay): first
 * the same place in its box as the live click (`at`), then the centres of its first boxes and of
 * its bounding box (`leafBox`, around `quads`). Only points inside `leafBox`, the target's box
 * (`clip`, when the element is inside the target) and the viewport are kept. Pure.
 */
export function leafCandidatePoints(
  quads: readonly (readonly number[])[],
  leafBox: ClickBox | null,
  at: { x: number; y: number } | undefined,
  clip: ClickBox | null,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  if (!usableBox(leafBox)) return [];
  const points = [
    ...(at ? [{ x: leafBox.x + at.x * leafBox.width, y: leafBox.y + at.y * leafBox.height }] : []),
    ...quadCentres(quads),
    { x: leafBox.x + leafBox.width / 2, y: leafBox.y + leafBox.height / 2 },
  ];
  if (clip && !usableBox(clip)) return [];
  return keepPoints(points, leafBox, clip ? [clip] : [], viewport);
}

/** How far inside the target's box the padding points are (CSS pixels). */
const INSET = 2;

/**
 * Points in the target's padding, for a live click whose centres are all covered or clipped: the
 * middle of each edge, then each corner, `INSET` pixels inside the box. They are kept only inside
 * the viewport; a point there must land on the target itself. Pure.
 */
export function insetPoints(
  box: ClickBox | null,
  viewport: { width: number; height: number },
): { x: number; y: number }[] {
  if (!usableBox(box) || box.width < 2 * INSET + 1 || box.height < 2 * INSET + 1) return [];
  const left = box.x + INSET;
  const right = box.x + box.width - INSET - 1;
  const top = box.y + INSET;
  const bottom = box.y + box.height - INSET - 1;
  const midX = box.x + box.width / 2;
  const midY = box.y + box.height / 2;
  const points = [
    { x: midX, y: top },
    { x: midX, y: bottom },
    { x: left, y: midY },
    { x: right, y: midY },
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ];
  return keepPoints(points, box, [], viewport);
}

/**
 * Why the click check declined to click: the walk's refusals, no DevTools session (`setup`), or
 * (text spacing replays) no point on the element the live run clicked (`leaf`).
 */
export type ClickDecline = Exclude<WalkResult, true> | 'setup' | 'leaf';

/** Why the check refused, in words safe to show (no page text). */
export const CLICK_CHECK_REASONS: Record<ClickDecline, string> = {
  nested: 'the click point is on another control inside the target',
  outside: 'the click point is not on the target',
  shadow: 'the click point is inside a shadow tree the check cannot judge',
  moved: 'hovering the target changed what is at the click point',
  unknown: 'the click point on the target could not be checked',
  setup: 'the click point on the target could not be checked in this browser',
  leaf: 'the click point is not on the element the flow’s own run clicked',
};

/**
 * Runs in the isolated world: the element carrying `attr="nonce"`, in the document or an open
 * shadow root. Self-contained: it is sent as source text.
 */
function findMarked(attr: string, nonce: string): Element | null {
  const find = (root: Document | ShadowRoot, depth: number): Element | null => {
    const hit = root.querySelector(`[${attr}="${nonce}"]`);
    if (hit || depth > 10) return hit;
    for (const e of root.querySelectorAll('*')) {
      if (e.shadowRoot) {
        const inner = find(e.shadowRoot, depth + 1);
        if (inner) return inner;
      }
    }
    return null;
  };
  return find(document, 0);
}

/** Runs in the isolated world, on the pinned target: swaps the first mark for a second one. */
function swapMark(this: Element, attr: string, second: string): void {
  this.removeAttribute(attr);
  this.setAttribute(`${attr}-pinned`, second);
}

/** Runs in the isolated world, on the pinned target: whether it still has the second mark; removes it. */
function takeMark(this: Element, attr: string, second: string): boolean {
  const ok = this.getAttribute(`${attr}-pinned`) === second;
  this.removeAttribute(`${attr}-pinned`);
  return ok;
}

/** What `pinTarget` holds for one check: the isolated world and the target in it. */
export interface PinnedTarget {
  contextId: number;
  mainFrame: string;
  targetId: string;
}

/**
 * Finds the target `loc` in a new isolated world and holds it there by identity. The page's own
 * scripts can see the marks this puts on the target for a moment, so each step is verified:
 * 1. a random mark put on the element Playwright resolves (in the page's world);
 * 2. Playwright, outside the page's scripts: exactly one element has it, and it is `loc`;
 * 3. the isolated world finds that element and holds it, takes the mark off and puts a second
 *    random mark on it (the isolated world's DOM calls are the browser's own);
 * 4. Playwright again: exactly one element has the second mark, and it is `loc`;
 * 5. the held element still has the second mark, which is then taken off.
 * A page that moves a mark between the steps makes one of them fail. Undefined when any fails.
 */
async function pinTarget(
  page: Page,
  cdp: CDPSession,
  loc: Locator,
): Promise<PinnedTarget | undefined> {
  const first = randomUUID();
  const second = randomUUID();
  const isOnlyLoc = async (selector: string): Promise<boolean> => {
    const mark = page.locator(`css=${selector}`);
    return (await mark.count()) === 1 && (await loc.and(mark).count()) === 1;
  };
  const marked = await loc
    .evaluate(
      (el, [attr, value]) => el.setAttribute(attr as string, value as string),
      [CLICK_CHECK_ATTR, first],
    )
    .then(
      () => true,
      () => false,
    );
  let targetId: string | undefined;
  try {
    if (!marked || !(await isOnlyLoc(`[${CLICK_CHECK_ATTR}="${first}"]`))) return undefined;
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const mainFrame = frameTree.frame.id;
    const world = await cdp.send('Page.createIsolatedWorld', {
      frameId: mainFrame,
      worldName: 'clear-a11y-click-check',
      grantUniveralAccess: false,
    });
    const contextId = world.executionContextId;
    const found = await cdp.send('Runtime.evaluate', {
      expression: `(${findMarked.toString()})(${JSON.stringify(CLICK_CHECK_ATTR)}, ${JSON.stringify(first)})`,
      contextId,
    });
    targetId = found.result.objectId;
    if (!targetId || found.exceptionDetails) return undefined;
    const swapped = await cdp.send('Runtime.callFunctionOn', {
      objectId: targetId,
      functionDeclaration: swapMark.toString(),
      arguments: [{ value: CLICK_CHECK_ATTR }, { value: second }],
    });
    if (swapped.exceptionDetails) return undefined;
    const still = await isOnlyLoc(`[${CLICK_CHECK_ATTR}-pinned="${second}"]`);
    const taken = await cdp.send('Runtime.callFunctionOn', {
      objectId: targetId,
      functionDeclaration: takeMark.toString(),
      arguments: [{ value: CLICK_CHECK_ATTR }, { value: second }],
      returnByValue: true,
    });
    if (!still || taken.exceptionDetails || taken.result.value !== true) return undefined;
    const pinned = { contextId, mainFrame, targetId };
    targetId = undefined;
    return pinned;
  } catch {
    return undefined;
  } finally {
    if (targetId)
      await cdp.send('Runtime.releaseObject', { objectId: targetId }).catch(() => undefined);
    // Whatever happened, no mark stays on the page.
    await loc
      .evaluate((el, attr) => {
        el.removeAttribute(attr);
        el.removeAttribute(`${attr}-pinned`);
      }, CLICK_CHECK_ATTR)
      .catch(() => undefined);
  }
}

/** Most click-type listener signatures recorded for one element; more can't be matched. */
export const MAX_SIGS = 64;

/**
 * A listener's signature: a short hash (SHA-256, 16 hex digits) of its type, capture flag, place in
 * its script and its handler's source text. Two listeners with the same signature run the same
 * code; a swapped `onclick` or a second listener of the same type has another. Never logged or
 * reported. Pure.
 */
export function listenerSignature(l: {
  type: string;
  useCapture: boolean;
  lineNumber: number;
  columnNumber: number;
  handler?: { description?: string };
}): string {
  const code = createHash('sha256')
    .update(l.handler?.description ?? '')
    .digest('hex');
  return createHash('sha256')
    .update([l.type, l.useCapture ? '1' : '0', l.lineNumber, l.columnNumber, code].join('|'))
    .digest('hex')
    .slice(0, 16);
}

/**
 * The signatures (`listenerSignature`, sorted, repeats kept) of the click-type listeners on the
 * element with `backendNodeId`, or `unreadable`.
 */
async function listenerSigs(
  cdp: CDPSession,
  backendNodeId: number,
): Promise<string[] | 'unreadable'> {
  // Listeners are listed per world: the page's own (`addEventListener`, `onclick`) only show on
  // the node resolved in the page's main world. Their handlers come back in the node's object
  // group, released at the end. Resolving and listing are the browser's own calls, which the
  // page's scripts can't see or change.
  const objectGroup = `clear-a11y-listeners-${randomUUID()}`;
  try {
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId, objectGroup });
    if (!object.objectId) return 'unreadable';
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: object.objectId,
      depth: 1,
    });
    const sigs = listeners
      .filter((l) => l.backendNodeId === undefined || l.backendNodeId === backendNodeId)
      .filter((l) => CLICK_LISTENER_TYPES.has(l.type))
      .map(listenerSignature)
      .sort();
    return sigs.length > MAX_SIGS ? 'unreadable' : sigs;
  } catch {
    return 'unreadable';
  } finally {
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => undefined);
  }
}

/**
 * What the browser reports for an element between the hit and the target: a shadow root (open or
 * closed; not the browser's own user-agent roots, which `<svg><use>` and broken images always
 * have), or the signatures of its own click-type listeners (`listenerSigs`; empty when none), or
 * that they can't be read (`unreadable`).
 */
async function controlBetween(
  cdp: CDPSession,
  objectId: string,
): Promise<'shadow' | 'unreadable' | { sigs: string[] }> {
  const { node } = await cdp.send('DOM.describeNode', { objectId });
  const roots = (node.shadowRoots ?? []).filter((r) => r.shadowRootType !== 'user-agent');
  if (roots.length > 0) return 'shadow';
  const sigs = await listenerSigs(cdp, node.backendNodeId);
  return sigs === 'unreadable' ? sigs : { sigs };
}

/** Whether every signature in `replay` is in `live`, as often as it is there (multisets). Pure. */
export function sigsWithin(replay: readonly string[], live: readonly string[]): boolean {
  const left = new Map<string, number>();
  for (const s of live) left.set(s, (left.get(s) ?? 0) + 1);
  for (const s of replay) {
    const n = left.get(s) ?? 0;
    if (n === 0) return false;
    left.set(s, n - 1);
  }
  return true;
}

/**
 * Runs in an isolated world (`inPage`), on the hit node (`this`) at `view`, after `walkFromHit`
 * passed: where the walk stopped (`target`, or the target's label) when the event path reached it
 * from its light DOM (the element the path starts at, or one of its children), else null. A
 * shadow root on that element would have slotted the path somewhere the walk can't see: a closed
 * root hides `assignedSlot`, and on the element the path starts at, text the scan didn't map to a
 * `<slot>` (`startNode`). `checkPoint` asks the browser about it.
 */
export function lightStop(this: Node, target: Element, view: HitPoint): Element | null {
  const start = startNode(this, view);
  if (start === 'unknown' || !start) return null;
  let node: Node | null = start;
  let crossed = false;
  for (let depth = 0; node && depth < 5_000; depth++) {
    if (node instanceof ShadowRoot) {
      node = node.host;
      crossed = true;
      continue;
    }
    if (!(node instanceof Element)) return null;
    const stop = node === target || (node instanceof HTMLLabelElement && node.control === target);
    if (stop) return node === start || !crossed ? node : null;
    crossed = false;
    node = flatParent(node);
  }
  return null;
}

/** What `checkPoint` found at one point. */
type PointVerdict =
  { ok: true; leaf: ClickLeaf | null } | { ok: false; why: Exclude<WalkResult, true> | 'leaf' };

/**
 * Checks one whole-pixel point for the pinned target: the browser's hit test, `walkFromHit`, then
 * the browser's own view of every element between the hit and the target (`controlBetween`).
 *
 * On a live click an element between with click-type listeners of its own doesn't stop the click:
 * it runs as a plain click would, and the listeners' signatures are recorded with the path
 * (`heard`), the target's too (`own`). On a text spacing replay (`expect`) a signature the live run
 * didn't record at the same place, as often (`sigsWithin`), declines (`nested`); and so does a shadow host (not its user-agent root) where the walk
 * stopped, when the path reached it from its light DOM (`lightStop`; `shadow`): text or elements
 * slotted into a closed root, or text past the scan's bound, can't be followed. With `leafId` the
 * event path must start at that element itself (`leaf` otherwise): the element the live run
 * clicked, or the target for a point in its padding. When it passes, the path from the target to
 * where the event path starts comes back (`leafPath`; null when it can't be written).
 */
async function checkPoint(
  cdp: CDPSession,
  pinned: PinnedTarget,
  view: { x: number; y: number },
  page: { x: number; y: number },
  opts: { leafId?: string; expect?: ClickLeaf } = {},
): Promise<PointVerdict> {
  const release = async (objectId: string | undefined): Promise<void> => {
    if (objectId) await cdp.send('Runtime.releaseObject', { objectId }).catch(() => undefined);
  };
  const hit = await cdp.send('DOM.getNodeForLocation', {
    x: page.x,
    y: page.y,
    includeUserAgentShadowDOM: false,
    ignorePointerEventsNone: false,
  });
  // A point in a child frame: whatever is there, it isn't the target.
  if (hit.frameId !== pinned.mainFrame) return { ok: false, why: 'nested' };
  const { object } = await cdp.send('DOM.resolveNode', {
    backendNodeId: hit.backendNodeId,
    executionContextId: pinned.contextId,
  });
  const hitId = object.objectId;
  if (!hitId) return { ok: false, why: 'unknown' };
  // The point, and whether `startNode`'s bounds apply (text spacing replays only).
  const at: HitPoint = { ...view, bounded: opts.expect !== undefined };
  let listId: string | undefined;
  try {
    const walked = await cdp.send('Runtime.callFunctionOn', {
      objectId: hitId,
      functionDeclaration: inPage(walkFromHit),
      arguments: [{ objectId: pinned.targetId }, { value: INTERACTIVE_SELECTOR }, { value: at }],
      returnByValue: true,
    });
    if (walked.exceptionDetails) return { ok: false, why: 'unknown' };
    const value: unknown = walked.result.value;
    if (value !== true) {
      const why =
        value === 'nested' || value === 'shadow' || value === 'outside' ? value : 'unknown';
      return { ok: false, why };
    }
    if (opts.expect) {
      // DevTools sees closed roots, which the isolated world can't.
      const stop = await cdp.send('Runtime.callFunctionOn', {
        objectId: hitId,
        functionDeclaration: inPage(lightStop),
        arguments: [{ objectId: pinned.targetId }, { value: at }],
      });
      const stopId = stop.result.objectId;
      if (stop.exceptionDetails) {
        await release(stopId);
        return { ok: false, why: 'unknown' };
      }
      if (stopId) {
        try {
          const { node } = await cdp.send('DOM.describeNode', { objectId: stopId });
          const roots = (node.shadowRoots ?? []).filter((r) => r.shadowRootType !== 'user-agent');
          if (roots.length > 0) return { ok: false, why: 'shadow' };
        } finally {
          await release(stopId);
        }
      }
    }
    const list = await cdp.send('Runtime.callFunctionOn', {
      objectId: hitId,
      functionDeclaration: inPage(elementsBeforeStop),
      arguments: [{ objectId: pinned.targetId }, { value: MAX_BETWEEN }, { value: at }],
    });
    listId = list.result.objectId;
    if (list.exceptionDetails || !listId) return { ok: false, why: 'unknown' };
    const { result } = await cdp.send('Runtime.getProperties', {
      objectId: listId,
      ownProperties: true,
    });
    const elements = result
      .filter((p) => /^\d+$/.test(p.name) && p.value?.objectId)
      .sort((a, b) => Number(a.name) - Number(b.name));
    const heard: { at: number; sigs: string[] }[] = [];
    try {
      for (const e of elements) {
        const found = await controlBetween(cdp, e.value?.objectId as string);
        if (found === 'shadow') return { ok: false, why: 'shadow' };
        if (found === 'unreadable') {
          if (opts.expect) return { ok: false, why: 'nested' };
          continue;
        }
        if (found.sigs.length) heard.push({ at: Number(e.name), sigs: found.sigs });
      }
    } finally {
      for (const e of elements) await release(e.value?.objectId);
    }
    if (opts.leafId) {
      const same = await cdp.send('Runtime.callFunctionOn', {
        objectId: hitId,
        functionDeclaration: inPage(isLeaf),
        arguments: [{ objectId: opts.leafId }, { value: at }],
        returnByValue: true,
      });
      if (same.exceptionDetails || same.result.value !== true) return { ok: false, why: 'leaf' };
    }
    // The target's own click-type listeners, compared the same way.
    const { node: targetNode } = await cdp.send('DOM.describeNode', {
      objectId: pinned.targetId,
    });
    const own = await listenerSigs(cdp, targetNode.backendNodeId);
    if (own === 'unreadable' && opts.expect) return { ok: false, why: 'nested' };
    // On the live run's element, so the chain indices are the live run's.
    if (opts.expect) {
      const recorded = opts.expect.heard ?? [];
      const known = heard.every((h) => {
        const live = recorded.find((r) => r.at === h.at);
        return live !== undefined && sigsWithin(h.sigs, live.sigs);
      });
      if (!known || !sigsWithin(own === 'unreadable' ? [] : own, opts.expect.own ?? [])) {
        return { ok: false, why: 'nested' };
      }
    }
    const path = await cdp.send('Runtime.callFunctionOn', {
      objectId: hitId,
      functionDeclaration: inPage(leafPath),
      arguments: [{ objectId: pinned.targetId }, { value: MAX_LEAF_DEPTH }, { value: at }],
      returnByValue: true,
    });
    const leaf = path.exceptionDetails ? null : parseLeaf(path.result.value);
    if (!leaf) return { ok: true, leaf };
    return {
      ok: true,
      leaf: {
        ...leaf,
        ...(heard.length ? { heard } : {}),
        ...(Array.isArray(own) && own.length ? { own } : {}),
      },
    };
  } finally {
    await release(listId);
    await release(hitId);
  }
}

/** A `ClickLeaf` read back from the page, checked field by field, or null. Pure. */
export function parseLeaf(value: unknown): ClickLeaf | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as {
    label?: unknown;
    path?: unknown;
    at?: unknown;
    heard?: unknown;
    own?: unknown;
    self?: unknown;
  };
  if (v.label !== undefined && !(Number.isInteger(v.label) && (v.label as number) >= 0))
    return null;
  if (!Array.isArray(v.path) || v.path.length > MAX_LEAF_DEPTH + 1) return null;
  const path: ClickLeafStep[] = [];
  for (const raw of v.path as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const step = raw as {
      shadow?: unknown;
      index?: unknown;
      slotted?: unknown;
      tag?: unknown;
      print?: unknown;
    };
    if (step.shadow === true) {
      path.push({ shadow: true });
      continue;
    }
    const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
    const named =
      typeof step.tag === 'string' &&
      step.tag.length > 0 &&
      step.tag.length <= 100 &&
      typeof step.print === 'string' &&
      /^[0-9a-f]{8}$/.test(step.print);
    if (!named) return null;
    const tag = step.tag as string;
    const print = step.print as string;
    if (count(step.index) && step.slotted === undefined)
      path.push({ index: step.index, tag, print });
    else if (count(step.slotted) && step.index === undefined) {
      path.push({ slotted: step.slotted, tag, print });
    } else return null;
  }
  let at: { x: number; y: number } | undefined;
  if (v.at !== undefined) {
    const a = v.at as { x?: unknown; y?: unknown } | null;
    const frac = (n: unknown): n is number => finite(n) && n >= 0 && n <= 1;
    if (!a || !frac(a.x) || !frac(a.y)) return null;
    at = { x: a.x, y: a.y };
  }
  const sigList = (x: unknown): string[] | null =>
    Array.isArray(x) &&
    x.length <= MAX_SIGS &&
    x.every((t) => typeof t === 'string' && /^[0-9a-f]{16}$/.test(t))
      ? [...(x as string[])]
      : null;
  let heard: { at: number; sigs: string[] }[] | undefined;
  if (v.heard !== undefined) {
    if (!Array.isArray(v.heard) || v.heard.length > MAX_BETWEEN) return null;
    heard = [];
    for (const raw of v.heard as unknown[]) {
      const h = raw as { at?: unknown; sigs?: unknown } | null;
      if (!h || !Number.isInteger(h.at) || (h.at as number) < 0) return null;
      if ((h.at as number) > MAX_BETWEEN) return null;
      const sigs = sigList(h.sigs);
      if (!sigs) return null;
      heard.push({ at: h.at as number, sigs });
    }
  }
  let own: string[] | undefined;
  if (v.own !== undefined) {
    const sigs = sigList(v.own);
    if (!sigs) return null;
    own = sigs;
  }
  if (v.self !== undefined && !(typeof v.self === 'string' && /^[0-9a-f]{8}$/.test(v.self))) {
    return null;
  }
  return {
    ...(v.label !== undefined ? { label: v.label as number } : {}),
    path,
    ...(at ? { at } : {}),
    ...(heard?.length ? { heard } : {}),
    ...(own?.length ? { own } : {}),
    ...(v.self !== undefined ? { self: v.self as string } : {}),
  };
}

/** The box around `quads` (viewport CSS pixels), or null when there are none. Pure. */
export function quadsBox(quads: readonly (readonly number[])[]): ClickBox | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const q of quads) {
    if (q.length !== 8 || !q.every(finite)) continue;
    xs.push(q[0] as number, q[2] as number, q[4] as number, q[6] as number);
    ys.push(q[1] as number, q[3] as number, q[5] as number, q[7] as number);
  }
  if (xs.length === 0) return null;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A point `findClickPoint` found, with the element there as a path from the target. */
export interface FoundPoint {
  point: { x: number; y: number };
  /** The path to the element the point is on (`leafPath`), or null when it can't be written. */
  leaf: ClickLeaf | null;
}

/**
 * Finds the point to click on the target `loc` on `page` (see the module comment): the first of
 * `candidatePoints` where the browser's hit test, `walkFromHit` and the browser's view of the
 * elements between (`controlBetween`) all land on the target. A point that lands outside the
 * target moves on to the next; one on another control inside it, in a shadow tree or that can't
 * be checked stops the check. Never sends input. `cdp` is the page's DevTools session.
 *
 * On a live click (no `expect`), click-type listeners on elements between don't stop it: it
 * clicks as a plain click would, and records them (`heard`). After the centres come points in the
 * target's padding (`insetPoints`) that must land on the target itself, for a target whose
 * centres are all covered or clipped (a tall scroller, a clipped centre).
 *
 * With `expect` (a text spacing replay: the element the live run clicked), the element is found
 * from the target by its path (`findLeaf`: tags, and with `strict`, after hovering, fingerprints);
 * the points are where the live click landed in its box, then the centres of its boxes, kept
 * inside the target's box; and the hit must be that element itself. A point on something else
 * inside the target moves on to the next, and when none is left the check declines with `leaf`.
 * An element that is gone, changed or has no point to try declines too. An element between with
 * click-type listeners the live run didn't hear there declines (`nested`).
 */
export async function findClickPoint(
  page: Page,
  cdp: CDPSession,
  loc: Locator,
  box: ClickBox | null,
  viewport: { width: number; height: number },
  expect?: ClickLeaf,
  strict = true,
): Promise<FoundPoint | { refused: Exclude<ClickDecline, 'setup'> }> {
  const pinned = await pinTarget(page, cdp, loc);
  if (!pinned) return { refused: 'unknown' };
  let leafId: string | undefined;
  try {
    let quadsOf = pinned.targetId;
    if (expect) {
      const found = await cdp.send('Runtime.callFunctionOn', {
        objectId: pinned.targetId,
        functionDeclaration: inPage(findLeaf),
        arguments: [{ value: expect }, { value: strict }],
      });
      if (found.exceptionDetails) {
        // The thrown value is held in the isolated world until released.
        if (found.result.objectId) {
          await cdp
            .send('Runtime.releaseObject', { objectId: found.result.objectId })
            .catch(() => undefined);
        }
        return { refused: 'leaf' };
      }
      leafId = found.result.objectId;
      if (!leafId) return { refused: 'leaf' };
      quadsOf = leafId;
    }
    // The boxes of the target (or of the element the live run clicked), as the browser lays
    // them out.
    const { quads } = await cdp
      .send('DOM.getContentQuads', { objectId: quadsOf })
      .catch(() => ({ quads: [] as number[][] }));
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const vv = metrics.cssVisualViewport;
    // Pinch zoom, or a scroll offset between pixels: the page point isn't a whole pixel.
    if (vv.scale !== 1 || !Number.isInteger(vv.pageX) || !Number.isInteger(vv.pageY)) {
      return { refused: 'unknown' };
    }
    // On the live run's element: where the live click landed first, and only inside the target's
    // box unless the element is a label of the target. On a live click: the target's centres,
    // then points in its padding that must land on the target itself.
    const points: { point: { x: number; y: number }; self: boolean }[] = expect
      ? leafCandidatePoints(
          quads,
          quadsBox(quads),
          expect.at,
          expect.label === undefined ? (box ?? { x: 0, y: 0, width: 0, height: 0 }) : null,
          viewport,
        ).map((point) => ({ point, self: false }))
      : (() => {
          const centres = candidatePoints(quads, box, viewport);
          const inset = insetPoints(box, viewport).filter(
            (p) => !centres.some((c) => c.x === p.x && c.y === p.y),
          );
          return [
            ...centres.map((point) => ({ point, self: false })),
            ...inset.map((point) => ({ point, self: true })),
          ];
        })();
    if (expect && points.length === 0) return { refused: 'leaf' };
    let otherLeaf = false;
    for (const { point, self } of points) {
      const leafHere = expect ? leafId : self ? pinned.targetId : undefined;
      const verdict = await checkPoint(
        cdp,
        pinned,
        point,
        { x: vv.pageX + point.x, y: vv.pageY + point.y },
        { ...(leafHere ? { leafId: leafHere } : {}), ...(expect ? { expect } : {}) },
      );
      if (verdict.ok) return { point, leaf: verdict.leaf };
      if (verdict.why === 'outside') continue;
      if (verdict.why === 'leaf') {
        if (expect) otherLeaf = true;
        continue;
      }
      return { refused: verdict.why };
    }
    return { refused: otherLeaf ? 'leaf' : 'outside' };
  } catch {
    return { refused: 'unknown' };
  } finally {
    if (leafId)
      await cdp.send('Runtime.releaseObject', { objectId: leafId }).catch(() => undefined);
    await cdp.send('Runtime.releaseObject', { objectId: pinned.targetId }).catch(() => undefined);
  }
}

/**
 * Waits, after the pointer moved onto the point, for what hovering starts: running transitions
 * and animations with an end (a delayed `:hover` reveal), at most `capMs`, then two animation
 * frames. Runs in a fresh isolated world, whose timers and frame callbacks the page can't
 * replace. Never throws.
 */
export async function settleAfterHover(cdp: CDPSession, capMs = 1_000): Promise<void> {
  try {
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const world = await cdp.send('Page.createIsolatedWorld', {
      frameId: frameTree.frame.id,
      worldName: 'clear-a11y-click-settle',
      grantUniveralAccess: false,
    });
    await cdp.send('Runtime.evaluate', {
      expression: `new Promise((resolve) => {
        let wait = 0;
        for (const a of document.getAnimations()) {
          if (a.playState !== 'running' || !a.effect) continue;
          const end = Number(a.effect.getComputedTiming().endTime);
          const now = Number(a.currentTime ?? 0);
          if (Number.isFinite(end) && Number.isFinite(now)) wait = Math.max(wait, end - now);
        }
        const frames = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        setTimeout(frames, Math.min(Math.max(0, wait), ${capMs}));
        setTimeout(() => resolve(true), ${capMs + 500});
      })`,
      contextId: world.executionContextId,
      awaitPromise: true,
      returnByValue: true,
    });
  } catch {
    // Nothing to wait for, or the page went away: the check that follows decides.
  }
}
