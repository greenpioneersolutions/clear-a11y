import { getCdpSession, type Page } from '@clear-a11y/browser';
import type { ClickCandidate, CompositeItem } from '../rules/click-not-focusable.js';
import { delegatedSelectors, MAX_HANDLER_SOURCE } from './delegation.js';

/** Event types that make an element act like a mouse control. */
export const CLICK_EVENTS = ['click', 'mousedown', 'pointerdown', 'mouseup', 'pointerup'];
/** Event types that let a focused widget answer arrow keys. */
export const KEY_EVENTS = ['keydown', 'keyup', 'keypress'];
/** Most nodes with a key listener marked per page (`window.__clearA11yKeyTargets`). */
export const MAX_KEY_TARGETS = 200;
/** Event types whose handlers are read for delegation (`closest('.card')`) and double-clicks. */
export const DELEGATED_EVENTS = ['click', 'dblclick'];
/** Most click and double-click handlers whose source is read per page. */
export const MAX_HANDLERS_READ = 200;
/** Most elements marked as delegated or double-click targets per page. */
export const MAX_DELEGATED_TARGETS = 200;

export interface ClickCandidateInfo extends ClickCandidate {
  selector: string;
  name: string;
  html: string;
  /** The selector a delegated click handler tests, when `delegated`. */
  delegatedSelector?: string;
}

/** An element a double-click listener reacts to (its own listener, or a delegated one). */
export interface DoubleClickTargetInfo {
  selector: string;
  name: string;
  html: string;
  /** The selector a delegated handler tests (`closest('li label')`); empty for its own listener. */
  delegatedSelector: string;
  /** The element, or the nearest control around it, when it takes focus with Tab; else null. */
  focusTarget: string | null;
  /**
   * Buttons near it (in the nearest of its three closest ancestors that holds a control): an
   * "Edit" or "Open" button may do what the double-click does. At most three.
   */
  nearbyControls: { selector: string; name: string }[];
}

declare global {
  interface Window {
    __clearA11yClickTargets?: Set<Element>;
    __clearA11yClickFacts?: (el: Element) => ClickFacts;
    /** Elements a delegated click handler reacts to, with the selector it tests. */
    __clearA11yDelegated?: Map<Element, string>;
    /** Elements a double-click handler reacts to, with the selector it tests ('' for their own). */
    __clearA11yDblTargets?: Map<Element, string>;
    /** Nodes (elements or the document) with a keydown, keyup or keypress listener. */
    __clearA11yKeyTargets?: Set<Node>;
    /** The key listeners were read, so a missing mark means no listener. */
    __clearA11yKeyRead?: boolean;
  }
}

/** What the rule needs to know about an element besides why it is clickable. */
interface ClickFacts {
  /** The element, an ancestor or a descendant can receive focus (or a `<label>` has a control). */
  focusableNearby: boolean;
  visible: boolean;
  /** Could be a click-not-focusable finding: connected, not body/html, visible, nothing focusable nearby. */
  candidate: boolean;
}

/**
 * Runs in the page: installs `window.__clearA11yClickFacts`, the one test that both the listener
 * marking and the element sweep use, so only elements that could become click-not-focusable
 * findings count toward `keyboard.maxClickCandidates`. An `<a href>`, a `<button>` or anything
 * with `tabindex` (or inside or around one) is never a finding, so it no longer fills the limit.
 * The facts are the ones `classifyClickCandidate` reads, so the rule's results don't change.
 */
function installClickFacts(): void {
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const focusable = (el: Element) =>
    el.matches(FOCUSABLE) && !(el as HTMLButtonElement).disabled && h.isVisible(el);
  window.__clearA11yClickFacts = (el: Element): ClickFacts => {
    const label = el.closest('label') as HTMLLabelElement | null;
    // Cheap tests first: most elements on a busy page are links or buttons themselves.
    const focusableNearby =
      el.matches(FOCUSABLE) ||
      !!el.closest(FOCUSABLE) ||
      !!(label && label.control) ||
      Array.from(el.querySelectorAll(FOCUSABLE)).some(focusable);
    const r = el.getBoundingClientRect();
    const visible = h.isVisible(el) && r.width > 0 && r.height > 0;
    const candidate =
      el !== document.body &&
      el !== document.documentElement &&
      el.isConnected &&
      visible &&
      !focusableNearby;
    return { focusableNearby, visible, candidate };
  };
}

/**
 * Called on each listener target (as `this`, through the DevTools protocol): marks it when it
 * could be a finding and `full` is false. Returns whether it could be a finding.
 */
const MARK_TARGET = `function (full) {
  if (!(this instanceof Element) || !window.__clearA11yClickFacts) return false;
  if (!window.__clearA11yClickFacts(this).candidate) return false;
  if (!full) (window.__clearA11yClickTargets ||= new Set()).add(this);
  return true;
}`;

/** Listener targets examined at most, per `max`: bounds the DevTools round trips on huge pages. */
export const LISTENER_EXAMINE_FACTOR = 4;

/**
 * Marks elements that have a click-like listener attached directly to them, using the DevTools
 * protocol (`DOMDebugger.getEventListeners` over the whole tree). Listeners on `window`,
 * `document` and `<body>` are delegation and are ignored. Only targets that could be findings
 * are marked, at most `max`. Returns `'left'` when targets were left unexamined or unmarked (a
 * further target that could be a finding, or targets past `max * LISTENER_EXAMINE_FACTOR`),
 * `'failed'` when the DevTools read gave no document object (nothing was examined), else `'done'`.
 * A thrown DevTools error propagates; `collectClickCandidates` turns it into `'failed'`.
 */
export async function markListenerTargets(
  page: Page,
  max: number,
): Promise<'left' | 'done' | 'failed'> {
  const cdp = await getCdpSession(page);
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    if (!result.objectId) return 'failed';
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: -1,
      pierce: true,
    });
    const all = [
      ...new Set(
        listeners
          .filter((l) => CLICK_EVENTS.includes(l.type) && l.backendNodeId !== undefined)
          .map((l) => l.backendNodeId as number),
      ),
    ];
    // Key listeners decide whether a composite widget's items have a keyboard path. A failed read
    // leaves `__clearA11yKeyRead` unset, so those items are still reported.
    await markKeyTargets(cdp, listeners).catch(() => undefined);
    let marked = 0;
    for (const [i, backendNodeId] of all.entries()) {
      if (i >= max * LISTENER_EXAMINE_FACTOR) return 'left';
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      const full = marked >= max;
      const { result: counted } = await cdp.send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: MARK_TARGET,
        arguments: [{ value: full }],
        returnByValue: true,
      });
      if (counted.value !== true) continue;
      // One more target that could be a finding than the limit allows: it was left out.
      if (full) return 'left';
      marked += 1;
    }
    return 'done';
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Called on a node with a key listener (as `this`): marks it. */
const MARK_KEY = `function () {
  (window.__clearA11yKeyTargets ||= new Set()).add(this);
  return true;
}`;

type CdpSession = Awaited<ReturnType<typeof getCdpSession>>;
type CdpListener = { type: string; backendNodeId?: number };

/**
 * Marks, in the page, the nodes with a keydown, keyup or keypress listener (at most
 * `MAX_KEY_TARGETS`, from the document read `markListenerTargets` already made). Listeners on
 * `window` are not read: the engine's own context watch listens for Tab there, so every page
 * would seem to answer keys. Sets `window.__clearA11yKeyRead` last, so a read cut short marks
 * nothing as read.
 */
async function markKeyTargets(cdp: CdpSession, listeners: readonly CdpListener[]): Promise<void> {
  const nodes = [
    ...new Set(
      listeners
        .filter((l) => KEY_EVENTS.includes(l.type) && l.backendNodeId !== undefined)
        .map((l) => l.backendNodeId as number),
    ),
  ].slice(0, MAX_KEY_TARGETS);
  for (const backendNodeId of nodes) {
    const { object } = await cdp
      .send('DOM.resolveNode', { backendNodeId })
      .catch(() => ({ object: undefined }));
    if (!object?.objectId) continue;
    await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: MARK_KEY,
      returnByValue: true,
    });
  }
  await cdp.send('Runtime.evaluate', { expression: 'window.__clearA11yKeyRead = true;' });
}

/** Called on a listener's node (as `this`): marks the elements the handler's selectors match. */
const MARK_DELEGATED = `function (type, selectors, max) {
  const root = this;
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  const map = type === 'click'
    ? (window.__clearA11yDelegated ||= new Map())
    : (window.__clearA11yDblTargets ||= new Map());
  let n = 0;
  for (const sel of selectors) {
    let els = [];
    try {
      els = Array.from(root.querySelectorAll(sel));
      if (root instanceof Element && root.matches(sel)) els.unshift(root);
    } catch (e) {
      continue;
    }
    for (const el of els) {
      if (map.size >= max) return n;
      if (!map.has(el)) {
        map.set(el, sel);
        n++;
      }
    }
  }
  return n;
}`;

/** Called on a node with its own double-click listener (as `this`): marks it. */
const MARK_DOUBLE_CLICK = `function (max) {
  if (!(this instanceof Element) || this === document.body || this === document.documentElement)
    return false;
  const map = (window.__clearA11yDblTargets ||= new Map());
  if (map.size >= max) return false;
  if (!map.has(this)) map.set(this, '');
  return true;
}`;

/** Called on a handler function (as `this`): its source text, or '' for a listener object. */
const HANDLER_SOURCE = `function (max) {
  try {
    return Function.prototype.toString.call(this).slice(0, max);
  } catch (e) {
    return '';
  }
}`;

/**
 * Reads the click and double-click listeners of the page (DevTools protocol, the whole tree and
 * `window`) and marks, in the page, the elements they react to:
 * - a handler whose source tests the event target with a selector (`closest('.card')`,
 *   `matches('td.editable')`, `classList.contains('todo')`, see `delegatedSelectors`) marks the
 *   elements under its node (the document for `window`) that match: delegation (F54);
 * - a double-click handler that tests no selector marks its own element (not `<html>` or `<body>`).
 * At most `MAX_HANDLERS_READ` handlers are read and `max` elements marked. Returns `'failed'`
 * when there was no document object; a thrown DevTools error propagates.
 */
export async function markDelegatedTargets(page: Page, max: number): Promise<'done' | 'failed'> {
  const cdp = await getCdpSession(page);
  const objectGroup = 'clear-a11y-delegation';
  try {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const doc = await cdp.send('Runtime.evaluate', { expression: 'document', objectGroup });
    const win = await cdp.send('Runtime.evaluate', { expression: 'window', objectGroup });
    const docId = doc.result.objectId;
    if (!docId) return 'failed';
    const roots = [{ objectId: docId, depth: -1 }];
    if (win.result.objectId) roots.push({ objectId: win.result.objectId, depth: 0 });
    let read = 0;
    for (const root of roots) {
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
        objectId: root.objectId,
        depth: root.depth,
        pierce: true,
      });
      for (const l of listeners) {
        if (!DELEGATED_EVENTS.includes(l.type)) continue;
        if (read >= MAX_HANDLERS_READ) return 'done';
        read += 1;
        let source = '';
        const handler = l.handler?.objectId;
        if (handler) {
          const { result } = await cdp
            .send('Runtime.callFunctionOn', {
              objectId: handler,
              functionDeclaration: HANDLER_SOURCE,
              arguments: [{ value: MAX_HANDLER_SOURCE }],
              returnByValue: true,
            })
            .catch(() => ({ result: { value: '' } }));
          source = typeof result.value === 'string' ? result.value : '';
        }
        const selectors = delegatedSelectors(source);
        // Listeners on window have no node: their selectors are resolved in the document.
        let node: string | undefined = docId;
        if (l.backendNodeId !== undefined) {
          const { object } = await cdp
            .send('DOM.resolveNode', { backendNodeId: l.backendNodeId, objectGroup })
            .catch(() => ({ object: undefined }));
          node = object?.objectId;
        } else if (!selectors.length) continue;
        if (!node) continue;
        if (selectors.length) {
          await cdp.send('Runtime.callFunctionOn', {
            objectId: node,
            functionDeclaration: MARK_DELEGATED,
            arguments: [{ value: l.type }, { value: selectors }, { value: max }],
            returnByValue: true,
          });
        } else if (l.type === 'dblclick') {
          await cdp.send('Runtime.callFunctionOn', {
            objectId: node,
            functionDeclaration: MARK_DOUBLE_CLICK,
            arguments: [{ value: max }],
            returnByValue: true,
          });
        }
      }
    }
    return 'done';
  } finally {
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
}

/**
 * Runs in the page: the elements a double-click handler reacts to (marked by
 * `markDelegatedTargets`, plus `ondblclick` attributes), visible and not inside a text field, at
 * most `max`, with the control a keyboard user would focus to do the same (the element or the
 * nearest focusable element around it, in the Tab order).
 */
export function analyzeDoubleClickTargets(max: number): DoubleClickTargetInfo[] {
  const h = window.__clearA11y;
  if (!h || !document.body) return [];
  const marked = new Map(window.__clearA11yDblTargets ?? []);
  for (const el of Array.from(document.body.querySelectorAll('[ondblclick]')))
    if (!marked.has(el)) marked.set(el, '');
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const tabbable = (el: Element): boolean =>
    el.matches(FOCUSABLE) &&
    (el as HTMLElement).tabIndex >= 0 &&
    !(el as HTMLButtonElement).disabled &&
    h.isVisible(el);
  const out: DoubleClickTargetInfo[] = [];
  for (const [el, delegatedSelector] of marked) {
    if (out.length >= max) break;
    if (!el.isConnected || el === document.body || el === document.documentElement) continue;
    // A text field selects a word on double-click: that is the browser's, not the page's.
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))
      continue;
    const r = el.getBoundingClientRect();
    if (!h.isVisible(el) || r.width === 0 || r.height === 0) continue;
    let focus: Element | null = null;
    for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
      if (tabbable(p)) {
        focus = p;
        break;
      }
    }
    const nearby: { selector: string; name: string }[] = [];
    let up: Element | null = el.parentElement;
    for (let level = 0; up && up !== document.body && level < 3; level++, up = up.parentElement) {
      const buttons = Array.from(
        up.querySelectorAll('button, [role=button], a[href^="#"], input[type=button]'),
      ).filter((b) => b !== focus && !el.contains(b) && tabbable(b));
      if (!buttons.length) continue;
      for (const b of buttons.slice(0, 3)) {
        const name = (
          b.getAttribute('aria-label') ||
          (b as HTMLElement).innerText ||
          (b as HTMLInputElement).value ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        nearby.push({ selector: h.selector(b), name });
      }
      break;
    }
    out.push({
      selector: h.selector(el),
      name: ((el as HTMLElement).innerText ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
      html: h.snippet(el),
      delegatedSelector,
      focusTarget: focus ? h.selector(focus) : null,
      nearbyControls: nearby,
    });
  }
  return out;
}

/**
 * Runs in the page: turns marked listeners, onclick and pointer cursors into candidates. Only
 * elements that could be findings (`__clearA11yClickFacts`) are kept, at most `max` in all.
 * `poolFull` says the element sweep found one more such element than the limit allows.
 */
function analyzeClickCandidates(max: number): {
  candidates: ClickCandidateInfo[];
  poolFull: boolean;
} {
  const h = window.__clearA11y;
  const facts = window.__clearA11yClickFacts;
  if (!h || !facts) throw new Error('helpers not installed');

  /**
   * For an element that is (or sits in) an item of a listbox, menu, menubar, grid, treegrid or
   * tree: how the keyboard reaches the items (`CompositeItem`). Declared here because
   * `page.evaluate` sends only this function to the page.
   */
  function compositeReader(
    helpers: NonNullable<Window['__clearA11y']>,
  ): (el: Element) => CompositeItem | undefined {
    const ITEM =
      '[role=option], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=treeitem], [role=gridcell], [role=row]';
    const CONTAINER =
      '[role=listbox], [role=menu], [role=menubar], [role=grid], [role=treegrid], [role=tree]';
    const FOCUSABLE =
      'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
    const keyRead = window.__clearA11yKeyRead === true;
    const keyTargets = window.__clearA11yKeyTargets ?? new Set<Node>();
    const tabbable = (e: Element) =>
      e.matches(FOCUSABLE) &&
      (e as HTMLElement).tabIndex >= 0 &&
      !(e as HTMLButtonElement).disabled &&
      helpers.isVisible(e);
    const ids = (e: Element, attr: string) =>
      (e.getAttribute(attr) ?? '').split(' ').filter((t) => t.length > 0);
    const keyHandler = (n: Node): boolean =>
      keyTargets.has(n) ||
      (n instanceof Element &&
        (n.hasAttribute('onkeydown') ||
          n.hasAttribute('onkeyup') ||
          n.hasAttribute('onkeypress'))) ||
      typeof (n as HTMLElement).onkeydown === 'function' ||
      typeof (n as HTMLElement).onkeyup === 'function';
    const keyListened = (owner: Element): boolean | undefined => {
      if (!keyRead) return undefined;
      // `window.onkeydown` is the page's own; listeners added to window are not read (see
      // `markKeyTargets`).
      if (typeof window.onkeydown === 'function') return true;
      let n: Node | null = owner;
      for (let i = 0; n && i < 60; i++) {
        if (keyHandler(n)) return true;
        n = n.parentNode ?? ((n as ShadowRoot).host || null);
      }
      return false;
    };
    const byContainer = new Map<Element, Omit<CompositeItem, 'itemRole'>>();
    const ownerOf = (container: Element): Omit<CompositeItem, 'itemRole'> => {
      const containerRole = (container.getAttribute('role') ?? '').trim();
      let owner: Element | null = null;
      let via: CompositeItem['via'] = null;
      if (tabbable(container)) {
        owner = container;
        via = container.hasAttribute('aria-activedescendant') ? 'activedescendant' : 'container';
      }
      if (!owner) {
        const id = container.id;
        for (const e of Array.from(
          document.querySelectorAll('[aria-activedescendant], [aria-controls], [aria-owns]'),
        )) {
          if (!tabbable(e)) continue;
          const active = (e.getAttribute('aria-activedescendant') ?? '').trim();
          const activeEl = active ? document.getElementById(active) : null;
          if (activeEl && container.contains(activeEl)) {
            owner = e;
            via = 'activedescendant';
            break;
          }
          const names =
            !!id && (ids(e, 'aria-controls').includes(id) || ids(e, 'aria-owns').includes(id));
          if (
            names &&
            e.matches('[role=combobox], input:not([type]), input[type=text], input[type=search]')
          ) {
            owner = e;
            via = 'combobox';
            break;
          }
        }
      }
      if (!owner) {
        // ARIA 1.1 combobox: the combobox wraps the text box and the popup.
        const box = container.parentElement?.closest('[role=combobox]');
        const input = box
          ? Array.from(box.querySelectorAll('input, [contenteditable="true"]')).find(tabbable)
          : undefined;
        if (input) {
          owner = input;
          via = 'combobox';
        }
      }
      if (!owner) {
        const item = Array.from(container.querySelectorAll(ITEM)).find(
          (i) => i.closest(CONTAINER) === container && tabbable(i),
        );
        if (item) {
          owner = item;
          via = 'roving';
        }
      }
      if (!owner) return { containerRole, via: null };
      const listened = keyListened(owner);
      return {
        containerRole,
        via,
        owner: helpers.selector(owner),
        ...(listened === undefined ? {} : { keyListener: listened }),
      };
    };
    return (el: Element) => {
      const item = el.closest(ITEM);
      const container = item?.closest(CONTAINER);
      if (!item || !container) return undefined;
      let facts = byContainer.get(container);
      if (!facts) {
        facts = ownerOf(container);
        byContainer.set(container, facts);
      }
      return { itemRole: (item.getAttribute('role') ?? '').trim(), ...facts };
    };
  }
  const listened = window.__clearA11yClickTargets ?? new Set<Element>();
  const delegated = window.__clearA11yDelegated ?? new Map<Element, string>();
  const pointer = (el: Element) => getComputedStyle(el).cursor === 'pointer';
  const onclick = (el: Element) =>
    el.hasAttribute('onclick') || typeof (el as HTMLElement).onclick === 'function';
  const composite = compositeReader(h);

  const pool: Element[] = [];
  for (const el of listened) {
    if (pool.length >= max) break;
    if (facts(el).candidate) pool.push(el);
  }
  // Elements a delegated handler reacts to come next: only a click can tell what they do.
  for (const el of delegated.keys()) {
    if (pool.length >= max) break;
    if (!listened.has(el) && facts(el).candidate) pool.push(el);
  }
  const pooled = new Set(pool);
  let poolFull = false;
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (pooled.has(el)) continue;
    // The topmost element of a pointer-cursor region, or an element with an onclick handler.
    const clickable =
      onclick(el) || (pointer(el) && !(el.parentElement && pointer(el.parentElement)));
    if (!clickable || !facts(el).candidate) continue;
    if (pool.length >= max) {
      poolFull = true;
      break;
    }
    pool.push(el);
  }

  return {
    candidates: pool.map((el) => {
      const { focusableNearby, visible } = facts(el);
      return {
        selector: h.selector(el),
        name: (
          (el as HTMLElement).innerText ||
          el.getAttribute('aria-label') ||
          el.getAttribute('alt') ||
          el.getAttribute('title') ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        html: h.snippet(el),
        hasListener: listened.has(el),
        hasOnclick: onclick(el),
        pointerCursor: pointer(el),
        focusableNearby,
        visible,
        ...(delegated.has(el)
          ? { delegated: true, delegatedSelector: delegated.get(el) ?? '' }
          : {}),
        ...((item) => (item ? { composite: item } : {}))(composite(el)),
      };
    }),
    poolFull,
  };
}

/** What one click-candidate read saw, for `clickReadCapped`. */
export interface ClickRead {
  /** Listener targets were left unexamined or unmarked (`markListenerTargets`). */
  listenersLeft: boolean;
  /** The in-page element sweep found more candidates than the limit allows. */
  poolFull: boolean;
}

/**
 * Pure: did `keyboard.maxClickCandidates` cut the read? Only elements that could be
 * click-not-focusable findings count toward the limit, and a read that exactly fills it is not
 * cut: true only when such elements were really left unexamined.
 */
export function clickReadCapped(read: ClickRead): boolean {
  return read.listenersLeft || read.poolFull;
}

/**
 * Collects elements that act like mouse controls and could be click-not-focusable findings, with
 * the facts the rule needs. `truncated` says `max` cut the read (`clickReadCapped`).
 * `listenersFailed` says the DevTools listener read failed, so listener-only targets (no `onclick`,
 * no pointer cursor) were never examined; the in-page sweep still ran. `listenerError` says why.
 *
 * With `delegation`, click and double-click handlers are also read for delegation
 * (`markDelegatedTargets`): elements a delegated click handler reacts to become candidates
 * (`delegated`), and `doubleClick` lists the elements a double-click handler reacts to.
 * `delegationFailed` says that read failed, so delegated and double-click targets are missing.
 */
export async function collectClickCandidates(
  page: Page,
  max: number,
  options: { delegation?: boolean } = {},
): Promise<{
  candidates: ClickCandidateInfo[];
  truncated: boolean;
  listenersFailed: boolean;
  listenerError?: string;
  doubleClick?: DoubleClickTargetInfo[];
  delegationFailed?: boolean;
}> {
  await page.evaluate(installClickFacts);
  let listenerError: string | undefined;
  const listeners = await markListenerTargets(page, max).catch((err: unknown) => {
    listenerError = String(err);
    return 'failed' as const;
  });
  if (listeners === 'failed') listenerError ??= 'no document object';
  const delegation = options.delegation
    ? await markDelegatedTargets(page, MAX_DELEGATED_TARGETS).catch(() => 'failed' as const)
    : null;
  const { candidates, poolFull } = await page.evaluate(analyzeClickCandidates, max);
  const doubleClick = options.delegation
    ? await page.evaluate(analyzeDoubleClickTargets, MAX_DELEGATED_TARGETS).catch(() => [])
    : undefined;
  return {
    candidates,
    truncated: clickReadCapped({ listenersLeft: listeners === 'left', poolFull }),
    listenersFailed: listeners === 'failed',
    ...(listenerError ? { listenerError } : {}),
    ...(doubleClick ? { doubleClick } : {}),
    ...(delegation === 'failed' ? { delegationFailed: true } : {}),
  };
}
