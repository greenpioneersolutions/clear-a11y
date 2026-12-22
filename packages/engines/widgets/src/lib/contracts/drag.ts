import { getCdpSession, type Page } from '@clear-a11y/browser';
import {
  dragKeyboardRule,
  evaluateDragKeyboard,
  groupDragCandidates,
  needsKeyTrial,
  type DragGroup,
  type KeyTrial,
  type RawDragCandidate,
} from '../../rules/drag-keyboard.js';
import type { Driver } from '../driver.js';
import { isDestructiveName, PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Listener types read over the DevTools protocol to find drag handles and drop zones. */
export const DRAG_EVENTS = [
  'mousedown',
  'pointerdown',
  'mousemove',
  'pointermove',
  'dragstart',
  'drop',
];

/** Most listener targets examined per page. */
const MAX_LISTENER_TARGETS = 400;

declare global {
  interface Window {
    /** Elements with drag-related listeners of their own, and the event types, from `markDragListeners`. */
    __ca11yDragListened?: Map<Element, string[]>;
    /** The item and handle a drag key trial watches, held across key presses. */
    __ca11yDragWatched?: { item: Element | null; handle: Element | null; list: Element | null };
  }
}

/** Called on each listener target (as `this`, through the DevTools protocol) with its event type. */
const MARK_TARGET = `function (type) {
  if (!(this instanceof Element)) return false;
  if (this === document.body || this === document.documentElement) return false;
  var map = window.__ca11yDragListened || (window.__ca11yDragListened = new Map());
  var types = map.get(this) || [];
  if (types.indexOf(type) < 0) types.push(type);
  map.set(this, types);
  return true;
}`;

/**
 * Marks elements that have drag-related listeners attached to them directly
 * (`DOMDebugger.getEventListeners` over the whole tree, piercing shadow roots), the way
 * engine-visual reads hover listeners. Listeners on `window`, `document` and `<body>` are
 * delegation and are ignored. Returns false when the DevTools read did not work: markup signals
 * (`draggable`, library markup, `aria-roledescription`) still count.
 */
export async function markDragListeners(page: Page): Promise<boolean> {
  const cdp = await getCdpSession(page).catch(() => null);
  if (!cdp) return false;
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return false;
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: -1,
      pierce: true,
    });
    const targets = new Map<number, Set<string>>();
    for (const l of listeners) {
      if (!DRAG_EVENTS.includes(l.type) || l.backendNodeId === undefined) continue;
      const types = targets.get(l.backendNodeId) ?? new Set<string>();
      types.add(l.type);
      targets.set(l.backendNodeId, types);
    }
    let examined = 0;
    for (const [backendNodeId, types] of targets) {
      if (examined++ >= MAX_LISTENER_TARGETS) break;
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      for (const type of types)
        await cdp.send('Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration: MARK_TARGET,
          arguments: [{ value: type }],
          returnByValue: true,
        });
    }
    return true;
  } catch {
    return false;
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/**
 * Runs in the page (needs `window.__clearA11y`; reads `window.__ca11yDragListened`).
 * Self-contained: no closures over module scope. Finds dragged elements and drop zones and what
 * a keyboard user has near them.
 */
export function collectDragCandidates(): RawDragCandidate[] {
  const h = window.__clearA11y!;
  const listened = window.__ca11yDragListened ?? new Map<Element, string[]>();
  const MAX_ELEMENTS = 5_000;
  const MAX_CANDIDATES = 200;
  /** Markup of drag-and-drop libraries (react-beautiful-dnd and its fork, jQuery UI, Angular CDK). */
  const LIBRARY =
    '[data-rbd-drag-handle-draggable-id], [data-rfd-drag-handle-draggable-id], [data-rbd-draggable-id], [data-rfd-draggable-id], .ui-sortable-handle, .ui-draggable, .cdk-drag, .cdk-drag-handle, [aria-grabbed]';
  /** Libraries whose handles move with Space and the arrow keys out of the box, and aria-grabbed. */
  const KEYBOARD_LIBRARY =
    '[data-rbd-drag-handle-draggable-id], [data-rfd-drag-handle-draggable-id], [aria-grabbed]';
  const LISTISH = 'li, tr, [role~="listitem"], [role~="option"], [role~="row"], [role~="treeitem"]';
  /** Native controls and widgets with their own keyboard contract (sliders, splitters). */
  const EXCLUDED =
    'input, select, textarea, [contenteditable=""], [contenteditable="true"], [role~="slider"], [role~="scrollbar"], [role~="separator"], [aria-hidden="true"], [inert]';
  const INTERACTIVE =
    'a[href], button, summary, [role~="button"], [role~="link"], [role~="tab"], [role~="menuitem"], [role~="option"], [role~="checkbox"], [role~="switch"], [role~="radio"], [role~="treeitem"], [role~="gridcell"]';
  const CONTROLS =
    'a[href], button, summary, input:not([type=hidden]), select, textarea, [role~="button"], [role~="link"], [role~="menuitem"], [tabindex]';
  const MOVE_CONTROLS =
    'button, a[href], summary, input[type=button], input[type=submit], [role~="button"], [role~="link"], [role~="menuitem"]';
  const FIELD_CONTROLS =
    'select, input[type=number], input[type=range], [role~="slider"], [role~="spinbutton"], [role~="combobox"]';
  const DOWN = ['mousedown', 'pointerdown'];
  const MOVE = ['mousemove', 'pointermove'];
  const GRAB = /^(-webkit-)?(grab|grabbing)$|^move$/;
  const DRAG_WORDS = /\b(drag|draggable|sortable|movable|moveable|reorderable)\b/i;
  const MOVE_NAME =
    /\b(move|moves|reorder|re-order|rearrange|sort|position|priority|up|down|left|right|earlier|later|higher|lower|first|last|top|bottom|forward|backward|backwards|promote|demote|increase|decrease)\b/i;
  const TOP = new Set(['BODY', 'HTML', 'MAIN']);

  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (el: Element) =>
    (
      clean(el.getAttribute('aria-label')) ||
      (el instanceof HTMLInputElement ? clean(el.value) : '') ||
      clean(el.textContent) ||
      clean(el.getAttribute('title'))
    ).slice(0, 120);
  const big = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width * r.height > (window.innerWidth * window.innerHeight) / 2;
  };

  // 1. Elements dragged with the mouse, and why.
  const found: { el: Element; signals: string[]; kind: 'sortable' | 'handle' }[] = [];
  const dropZones: Element[] = [];
  const all = Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, MAX_ELEMENTS);
  for (const el of all) {
    if (found.length >= MAX_CANDIDATES) break;
    if (el.closest(EXCLUDED)) continue;
    const types = listened.get(el) ?? [];
    const signals: string[] = [];
    const draggable = el.getAttribute('draggable') === 'true';
    if (draggable) signals.push('draggable="true"');
    if (el.matches(LIBRARY)) signals.push('drag-and-drop library markup');
    const roledescription = clean(el.getAttribute('aria-roledescription')).slice(0, 60);
    if (roledescription && DRAG_WORDS.test(roledescription))
      signals.push(`aria-roledescription="${roledescription}"`);
    if (types.includes('dragstart')) signals.push('a dragstart listener');
    const down = types.find((t) => DOWN.includes(t));
    if (down) {
      const cursor = getComputedStyle(el).cursor;
      const move = types.find((t) => MOVE.includes(t));
      if (GRAB.test(cursor)) signals.push(`a ${down} listener`, `cursor: ${cursor}`);
      else if (move && !el.matches(INTERACTIVE)) signals.push(`${down} and ${move} listeners`);
    }
    if (!signals.length) {
      if (types.includes('drop')) dropZones.push(el);
      continue;
    }
    if (!h.isVisible(el) || big(el)) continue;
    found.push({ el, signals, kind: draggable ? 'sortable' : 'handle' });
  }
  // A container whose listeners serve the items inside it (one dragstart on the list) is not a
  // handle of its own: keep the innermost elements.
  const dragged = found.filter((f) => !found.some((o) => o !== f && f.el.contains(o.el)));

  // 2. Items, lists and what can be focused.
  const itemOf = (el: Element) => el.closest(LISTISH) ?? el;
  const itemsByParent = new Map<Element, Set<Element>>();
  for (const f of dragged) {
    const item = itemOf(f.el);
    if (!item.parentElement) continue;
    const set = itemsByParent.get(item.parentElement) ?? new Set<Element>();
    set.add(item);
    itemsByParent.set(item.parentElement, set);
  }
  const focusable = (el: Element) =>
    el instanceof HTMLElement && el.tabIndex >= 0 && h.isFocusable(el) && h.isVisible(el);
  const regionsOf = (item: Element, list: Element | null, el: Element): Element[] => {
    const out: Element[] = [item];
    const near = list ?? el.parentElement;
    if (near && !TOP.has(near.tagName)) {
      out.push(near);
      const far = near.parentElement;
      if (far && !TOP.has(far.tagName)) out.push(far);
    }
    return out;
  };
  // Handles are never the control that does the same job: another card's "Move" handle is not a
  // Move button.
  const handles = new Set(dragged.map((f) => f.el));
  const moveControlIn = (regions: Element[], focusEl: Element | null): string | null => {
    for (const region of regions) {
      for (const c of Array.from(region.querySelectorAll(`${MOVE_CONTROLS}, ${FIELD_CONTROLS}`))) {
        if (handles.has(c) || c === focusEl || !h.isVisible(c)) continue;
        if (c.matches(FIELD_CONTROLS) || MOVE_NAME.test(nameOf(c))) return h.selector(c);
      }
    }
    return null;
  };

  const listOf = (f: { el: Element }): Element | null => {
    const item = itemOf(f.el);
    const parent = item.parentElement;
    return parent && (item.matches(LISTISH) || (itemsByParent.get(parent)?.size ?? 0) >= 2)
      ? parent
      : null;
  };
  const lists = new Set(dragged.map(listOf).filter((l): l is Element => l !== null));
  /**
   * The board around a list: the closest of its two nearest ancestors that holds another list of
   * dragged items (columns are often wrapped with their heading), else the list's parent.
   */
  const boardOf = (list: Element): Element | null => {
    let p = list.parentElement;
    for (let i = 0; i < 2 && p && !TOP.has(p.tagName); i++, p = p.parentElement) {
      const box = p;
      if ([...lists].some((l) => l !== list && box.contains(l))) return box;
    }
    return list.parentElement && !TOP.has(list.parentElement.tagName) ? list.parentElement : null;
  };

  const out: RawDragCandidate[] = [];
  for (const f of dragged) {
    const item = itemOf(f.el);
    const list = listOf(f);
    const listParent = list ? boardOf(list) : null;
    const focusEl = focusable(item)
      ? item
      : focusable(f.el)
        ? f.el
        : (dragged.find((o) => o !== f && item.contains(o.el) && focusable(o.el))?.el ?? null);
    const others = Array.from(item.querySelectorAll(CONTROLS)).filter(
      (c) =>
        c !== focusEl &&
        !handles.has(c) &&
        h.isVisible(c) &&
        !c.closest('[aria-hidden="true"], [inert]'),
    );
    out.push({
      selector: h.selector(f.el),
      kind: f.kind,
      signals: f.signals,
      item: h.selector(item),
      list: list ? h.selector(list) : null,
      listParent: listParent ? h.selector(listParent) : null,
      focus: focusEl ? h.selector(focusEl) : null,
      focusName: focusEl ? nameOf(focusEl) : '',
      declared:
        f.el.matches(KEYBOARD_LIBRARY) ||
        !!f.el.querySelector(KEYBOARD_LIBRARY) ||
        f.signals.some((s) => s.startsWith('aria-roledescription')),
      moveControl: moveControlIn(regionsOf(item, list, f.el), focusEl),
      otherControls: others.length,
    });
  }

  // 3. Drop zones: their own drop listener, nothing dragged in or around them, drawn on screen.
  for (const zone of dropZones) {
    if (out.length >= MAX_CANDIDATES) break;
    // Lists and board columns that take the page's own dragged items (even an empty column) are
    // judged with those items.
    const up = (el: Element) =>
      el.parentElement && !TOP.has(el.parentElement.tagName) ? el.parentElement : el;
    const around = up(up(zone));
    if (dragged.some((f) => around.contains(f.el) || f.el.contains(zone))) continue;
    if (!h.isVisible(zone) || big(zone)) continue;
    const near =
      zone.parentElement && !TOP.has(zone.parentElement.tagName) ? zone.parentElement : null;
    const regions = near ? [zone, near] : [zone];
    // A file field counts even when hidden: drop zone libraries hide it and open it on click.
    const file = regions
      .map((r) => r.querySelector('input[type=file]'))
      .find((x): x is Element => x !== null);
    const button = regions
      .flatMap((r) => Array.from(r.querySelectorAll(MOVE_CONTROLS)))
      .find((c) => h.isVisible(c));
    const alt = file ?? button ?? null;
    out.push({
      selector: h.selector(zone),
      kind: 'drop-zone',
      signals: ['a drop listener'],
      item: h.selector(zone),
      list: null,
      listParent: null,
      focus: null,
      focusName: '',
      declared: false,
      moveControl: alt ? h.selector(alt) : null,
      otherControls: 0,
    });
  }
  return out;
}

/** Finds drag groups on the current page: listeners first, then the markup read. */
export async function detectDrag(page: Page): Promise<Widget[]> {
  await page.evaluate(() => {
    window.__ca11yDragListened = new Map();
  });
  await markDragListeners(page);
  const groups = groupDragCandidates(await page.evaluate(collectDragCandidates));
  return groups.map((g) => ({ kind: 'drag' as const, selector: g.selector, drag: g }));
}

/** Where the watched item and handle are and what the page says, before and after the keys. */
export interface DragSnapshot {
  /** The watched item is still in the document. */
  connected: boolean;
  /** Selector of the item's parent (another list after a move between columns). */
  parent: string;
  /** The item's place among its parent's children. */
  index: number;
  /** The text of the list's items in order. */
  order: string;
  /** Page coordinates (scrolling taken out) of the item and the handle. */
  item: [number, number] | null;
  handle: [number, number] | null;
  /** Text of live regions on the page. */
  live: string;
  /** `aria-grabbed`, `aria-pressed`, `aria-valuenow`, `aria-valuetext` of the handle and item. */
  state: string;
}

/** How far (in CSS pixels) an item has to go to count as moved, so 1px focus rings don't count. */
const MOVE_PX = 4;

/** Pure: what a key sequence did, from the snapshots before and after it. */
export function compareDragSnapshots(
  before: DragSnapshot,
  after: DragSnapshot,
): Pick<KeyTrial, 'moved' | 'reacted'> {
  const far = (a: [number, number] | null, b: [number, number] | null) =>
    !!a && !!b && (Math.abs(a[0] - b[0]) >= MOVE_PX || Math.abs(a[1] - b[1]) >= MOVE_PX);
  const moved =
    after.connected !== before.connected ||
    after.parent !== before.parent ||
    after.index !== before.index ||
    after.order !== before.order ||
    far(before.item, after.item) ||
    far(before.handle, after.handle);
  return { moved, reacted: !moved && (after.live !== before.live || after.state !== before.state) };
}

/**
 * Runs in the page. With `first`, finds the item and handle by selector and holds on to them, so
 * later snapshots follow the same elements wherever the keys move them.
 */
function dragSnapshot(arg: { item: string; handle: string; first: boolean }): DragSnapshot | null {
  const h = window.__clearA11y!;
  if (arg.first || !window.__ca11yDragWatched) {
    const item = h.query(arg.item);
    window.__ca11yDragWatched = {
      item,
      handle: h.query(arg.handle),
      list: item?.parentElement ?? null,
    };
  }
  const { item, handle, list } = window.__ca11yDragWatched;
  if (!item) return null;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const pos = (el: Element | null): [number, number] | null => {
    if (!el || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    return [Math.round(r.left + window.scrollX), Math.round(r.top + window.scrollY)];
  };
  const parent = item.parentElement;
  const live = Array.from(
    document.querySelectorAll(
      '[aria-live]:not([aria-live="off"]), [role~="status"], [role~="alert"], [role~="log"]',
    ),
  )
    .map((e) => clean(e.textContent).slice(0, 200))
    .join('|');
  const state = [handle, item]
    .flatMap((el) =>
      ['aria-grabbed', 'aria-pressed', 'aria-valuenow', 'aria-valuetext'].map(
        (a) => el?.getAttribute(a) ?? '',
      ),
    )
    .join('|');
  return {
    connected: item.isConnected,
    parent: parent ? h.selector(parent) : '',
    index: parent ? Array.prototype.indexOf.call(parent.children, item) : -1,
    order: Array.from(list?.children ?? [])
      .slice(0, 50)
      .map((c) => clean(c.textContent).slice(0, 40))
      .join('|'),
    item: pos(item),
    handle: pos(handle),
    live,
    state,
  };
}

/**
 * Key sequences tried on a focused handle, each on a fresh page: pick up, move one step, drop,
 * as drag-and-drop libraries document it (Space for react-beautiful-dnd and dnd-kit, Enter for
 * dnd-kit), down for lists and right for rows and sliders. Arrow keys alone are covered too: a
 * handle that moves on arrows moves whether or not Space did anything first.
 */
export const DRAG_SEQUENCES: readonly (readonly string[])[] = [
  ['Space', 'ArrowDown', 'Space'],
  ['Space', 'ArrowRight', 'Space'],
  ['Enter', 'ArrowDown', 'Enter'],
  ['Enter', 'ArrowRight', 'Enter'],
];

/** Extra wait after each key, on top of the driver's settle time, for animated moves. */
const AFTER_MS = 150;

async function trySequence(
  drv: Driver,
  guard: PressGuard,
  group: DragGroup,
  keys: readonly string[],
): Promise<KeyTrial | null> {
  await guard.fresh();
  await drv.focus(group.focus!);
  if ((await drv.focused()) !== group.focus) return null;
  const before = await drv.evaluate(dragSnapshot, {
    item: group.item,
    handle: group.handle,
    first: true,
  });
  if (!before) return null;
  for (const key of keys) {
    await drv.press(key);
    await drv.page.waitForTimeout(AFTER_MS);
  }
  const after = await drv.evaluate(dragSnapshot, {
    item: group.item,
    handle: group.handle,
    first: false,
  });
  if (!after) return null;
  return { keys, ...compareDragSnapshots(before, after) };
}

/**
 * Drag contract: a group with no move control near it and a handle that takes focus gets the key
 * sequences above, under the press guard (no requests other than GET, no navigation, storage put
 * back). Then `evaluateDragKeyboard` judges the group.
 */
export async function runDrag(drv: Driver, widget: Widget): Promise<Problem[]> {
  const group = widget.drag;
  if (!group) return [];
  if (!needsKeyTrial(group) || isDestructiveName(group.focusName))
    return evaluateDragKeyboard({ group, trials: null });
  const guard = await PressGuard.install(drv);
  const trials: KeyTrial[] = [];
  try {
    for (const keys of DRAG_SEQUENCES) {
      const trial = await trySequence(drv, guard, group, keys).catch(() => null);
      if (!trial) continue;
      trials.push(trial);
      if (trial.moved) break;
    }
  } finally {
    await guard.dispose();
  }
  return evaluateDragKeyboard({ group, trials: trials.length ? trials : null });
}

export const DRAG_CONTRACT: KeyboardContract = {
  kind: 'drag',
  title: 'Drag and drop (sortable lists, boards, drag handles, drop zones)',
  roles: [
    'draggable="true" items',
    'elements with their own mousedown or pointerdown listener and a grab or move cursor, or with down and move listeners',
    'aria-roledescription naming dragging or sorting, aria-grabbed, and react-beautiful-dnd, jQuery UI or Angular CDK drag markup',
    'elements with their own drop listener (drop zones)',
  ],
  // The listbox pattern page; its rearrangeable listbox example is the APG's drag alternative.
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/listbox/',
  ruleIds: [dragKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Each dragged item, or a handle in it, can take focus, unless Move up and Move down buttons, a "Move to" menu, a select or a number field near it does the same job (for drop zones: a file field or a button).',
    },
    {
      keys: [...new Set(DRAG_SEQUENCES.flat())],
      expect:
        'On a focused handle with no such control near it, Space or Enter then an arrow key then Space or Enter moves the item: in its list, to another list or on screen. Each sequence runs on a fresh page; requests other than GET are blocked and navigations are stopped. Never a violation.',
    },
  ],
};
