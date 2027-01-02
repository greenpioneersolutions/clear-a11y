import {
  getCdpSession,
  readDocumentListeners,
  type Page,
  type Snapshot,
} from '@clear-a11y/browser';
import {
  handlerMovesFocus,
  isRouteChange,
  MAX_FOCUS_HANDLER_SOURCE,
  measureViewChange,
  type FocusPressInput,
  type LateEvent,
  type PressWindow,
  type RouteChange,
  type ViewObservation,
} from '../rules/context-change-on-focus.js';
import { openIsReplaceable } from './window-open-guard.js';

/**
 * Watches for changes of context during the focus walk (SC 3.2.1).
 *
 * In the page, a recorder logs what each Tab press caused: the elements that received focus
 * (from `focus` as well as `focusin`, which Chromium skips when a focus handler moves focus on),
 * `window.open()` calls (answered with `null`, so no window really opens; a page's own global
 * `open` is left alone), submit events, modal dialogs that appeared and the start of a
 * navigation (`beforeunload`). The log restarts
 * on every Tab keydown, so focus changes made by the engine itself between presses (the
 * focus-indicator measurements blur and refocus) are never attributed to a press. A keydown
 * inside an iframe never reaches the top document, so the engine also calls `discard()` after
 * its own focus changes.
 *
 * Outside the page, a route answers every main-frame navigation with a local `204 No Content`,
 * so the browser stays on the page, the walk can continue and the request never reaches the
 * server. The Navigation API `navigate` event tells which press started it and where it went.
 *
 * History API URL changes (`pushState`, `replaceState`, Back and Forward) are logged with each
 * press too, and popups (Playwright's `popup` event: a `target="_blank"` link clicked by a script)
 * are closed as soon as they open. A navigation, new window or route change is logged with the
 * press only when it happens while the focus event is being handled; one made at any other time
 * (a timer, a slow response) may belong to an earlier press, and popups are reported late, so
 * those are kept with their time instead (the settle window, `SETTLE_MS`). Neither a route change
 * nor a late change is reported from the walk alone: after the walk the engine focuses each
 * candidate by itself (`confirm`) and compares it with a wait in which nothing new has focus
 * (`background`), so a page's own timers are never blamed on whatever had focus. Focus that a
 * script moves away from the element Tab reached up to `FOCUS_SETTLE_MS` after the press, with no
 * key or pointer press in between, is kept the same way (a focus handler that moves focus on a
 * timer, #397): the read one tick after the press is too early to see it.
 *
 * A page that rearranges itself on focus (#397) is measured around each press: the Tab keydown
 * takes a visibility snapshot of the page as it is before focus moves, and a mutation observer
 * counts the elements the press touched. When it touched at least `MIN_TOUCHED` elements, or the
 * press changed the route, the read one tick later takes a second snapshot, and the two are
 * compared in Node with the shared visible-set diff (`measureViewChange`). The snapshots stay in
 * the page otherwise, so a quiet press costs one in-page scan and no transfer.
 */
export interface ContextWatch {
  /** Reads and clears the log of the press that just happened. */
  take(): Promise<FocusPressInput | null>;
  /** Clears the log without reading it: what the engine itself did between presses. */
  discard(): Promise<void>;
  /**
   * The presses of the walk and the changes kept with their time (made outside a focus event, or
   * popups). Ends that log: call it once, after the walk.
   */
  late(): Promise<{ presses: PressWindow[]; events: LateEvent[] }>;
  /**
   * With nothing newly focused, what the page does by itself within `waitMs` (blurs the focused
   * element first).
   */
  background(waitMs: number): Promise<FocusPressInput | null>;
  /**
   * Focuses `selector` by script, without scrolling, and returns what happened within `waitMs`.
   * Null when the element is gone.
   */
  confirm(selector: string, waitMs: number): Promise<FocusPressInput | null>;
  /** Puts back the address the watch started on when a route change moved it (path or query). */
  restoreUrl(): Promise<void>;
  stop(): Promise<void>;
}

/** How long after a press a navigation, new window or route change still counts as its own. */
export const SETTLE_MS = 300;
/**
 * How long after a press focus moved away by a script, with no key or pointer press, still counts
 * as the press's own (a focus handler that moves focus on a timer).
 */
export const FOCUS_SETTLE_MS = 500;
/**
 * A focus change this soon after a key or pointer press is that press's (or the handler running
 * with it); later ones, with no new input, came from a timer.
 */
const INPUT_GAP_MS = 50;
/**
 * Extra time for popups: Playwright reports one once its first response arrives, so the event
 * comes later than the click that opened it.
 */
const POPUP_LATENCY_MS = 500;
/** Most late changes kept per walk. */
const MAX_LATE = 100;
/** Elements a press must add, remove or restyle before what it changed on screen is measured. */
const MIN_TOUCHED = 20;
/** Most elements in one visibility snapshot. */
const MAX_SNAPSHOT = 2000;
/** Most presses per walk whose before and after snapshots are read (each is a transfer). */
const MAX_VIEW_READS = 40;

/** Limits for the in-page recorder. */
interface RecorderLimits {
  /**
   * Whether `window.open` may be replaced by the recorder: false when the page declares its own
   * global `open` (a menu's `open(0)`), which must keep working and opens no window (#583).
   */
  replaceOpen: boolean;
  maxLate: number;
  focusSettleMs: number;
  inputGapMs: number;
  minTouched: number;
  maxSnapshot: number;
  maxViewReads: number;
}

/** Raw log returned by the in-page recorder. */
interface RecorderLog {
  focused: { selector: string; tiny: boolean }[];
  finalSelector: string | null;
  finalRelated: boolean;
  finalHeldByModal: boolean;
  windowsOpened: string[];
  submitted: string[];
  modalsOpened: string[];
  /** Cross-document navigations the page started (Navigation API `navigate` event). */
  navigated: string[];
  /** Same-document URL changes (history API). */
  routes: RouteChange[];
  unload: boolean;
  /** When the press started (the Tab keydown or `arm`), epoch milliseconds. */
  pressAt: number;
  /** Snapshots around the press, when it touched many elements or changed the route. */
  view?: ViewObservation;
}

/**
 * A navigation, new window or route change the page made outside a focus event, or focus moved
 * away from the element Tab reached later than the press, with no key or pointer press.
 */
interface RecordedLate {
  kind: 'navigation' | 'new-window' | 'route-change' | 'focus-moved';
  at: number;
}

interface RecorderApi {
  take(): RecorderLog;
  /** Clears the log, keeping the press timing (the engine's own focus changes). */
  reset(): void;
  /**
   * Starts a press of the engine's own (a confirmation): clears the log and the timing, and logs
   * changes made outside a focus event too, until the next Tab keydown.
   */
  arm(): void;
  /** Reads the changes made outside focus events, and stops keeping them. */
  takeLate(): RecordedLate[];
}

declare global {
  interface Window {
    __ca11yContextWatch?: RecorderApi;
  }
}

/** Installs the in-page recorder. Self-contained: serialized with `toString` by `page.evaluate`. */
export function installContextRecorder(limits: RecorderLimits): void {
  if (window.__ca11yContextWatch) return;
  const h = window.__clearA11y;
  if (!h) throw new Error('helpers not installed');
  const { maxLate, minTouched, maxSnapshot, maxViewReads, focusSettleMs, inputGapMs } = limits;
  // Visibility snapshots (#397): every element gets a key that stays the same for the walk.
  const ids = new WeakMap<Element, number>();
  let nextId = 1;
  const keyOf = (el: Element): number => {
    let k = ids.get(el);
    if (!k) {
      k = nextId++;
      ids.set(el, k);
    }
    return k;
  };
  const skipTags = new Set([
    'SCRIPT',
    'STYLE',
    'TEMPLATE',
    'NOSCRIPT',
    'LINK',
    'META',
    'BR',
    'WBR',
  ]);
  const snapshot = (): Snapshot => {
    const visible: [number, number][] = [];
    const texts: [number, string][] = [];
    const all = document.body ? document.body.getElementsByTagName('*') : [];
    for (let i = 0; i < all.length && visible.length < maxSnapshot; i++) {
      const el = all[i] as Element;
      if (skipTags.has(el.tagName) || el.hasAttribute('data-clear-a11y-sentinel')) continue;
      if (
        typeof el.checkVisibility === 'function' &&
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const k = keyOf(el);
      visible.push([k, el.parentElement ? keyOf(el.parentElement) : 0]);
      let own = '';
      for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) own += n.textContent ?? '';
      own = own.replace(/\s+/g, ' ').trim();
      if (own) texts.push([k, own.slice(0, 200)]);
    }
    return { visible, texts };
  };
  // Elements a press added, removed or restyled (a subtree counts in full), from the Tab keydown on.
  let touched = 0;
  const tally = (records: MutationRecord[]) => {
    for (const r of records) {
      if (touched >= minTouched) return;
      if (r.type === 'attributes') {
        if (r.target instanceof Element) touched += 1 + r.target.getElementsByTagName('*').length;
        continue;
      }
      for (const list of [r.addedNodes, r.removedNodes]) {
        for (const n of Array.from(list)) {
          if (n instanceof Element) touched += 1 + n.getElementsByTagName('*').length;
        }
      }
    }
  };
  const observer = new MutationObserver(tally);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'open'],
  });
  let before: Snapshot | null = null;
  let viewReads = 0;
  /** What the focused element owns: itself, its `aria-controls` targets, and tab panels for a tab. */
  const ownedKeys = (el: Element): number[] => {
    const out = new Set<Element>([el]);
    const root = el.getRootNode() as Document | ShadowRoot;
    for (const id of (el.getAttribute('aria-controls') ?? '').split(/\s+/)) {
      const target = id ? root.getElementById?.(id) : null;
      if (target) out.add(target);
    }
    if (el.getAttribute('role') === 'tab') {
      for (const panel of Array.from(root.querySelectorAll('[role="tabpanel"]'))) out.add(panel);
    }
    return Array.from(out, keyOf);
  };
  // The page may fake `Date` (test clocks); the performance clock is harder to replace.
  const perf = window.performance;
  const origin = perf.timeOrigin;
  const now = (): number => origin + perf.now();
  const isTiny = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    return !h.isVisible(el) || r.width < 4 || r.height < 4;
  };
  const modals = (): Set<Element> =>
    new Set(
      Array.from(document.querySelectorAll('dialog, [aria-modal="true"]')).filter((d) => {
        if (d.tagName === 'DIALOG' && !d.matches(':modal')) return false;
        return h.isVisible(d);
      }),
    );
  const strip = (href: string): string => href.split('#')[0] ?? href;
  let focused: Element[] = [];
  let opened: string[] = [];
  let submitted: string[] = [];
  let navigated: string[] = [];
  let routes: RouteChange[] = [];
  let unload = false;
  let modalsBefore = modals();
  let pressAt = now();
  // True while a focus event is being dispatched (from the capturing `focus` listener on window
  // to the bubbling `focusin` one, or the next task): a navigation, new window or route change
  // then comes from the focus itself. One made at any other time (a timer, a slow response, the
  // page's own clock) may belong to an earlier press, so it is kept with its time instead and
  // confirmed after the walk.
  let inFocus = false;
  // A confirmation of the engine's own: everything counts, whenever it happens.
  let engineArmed = false;
  let lateOpen = true;
  const late: RecordedLate[] = [];
  // The element the current Tab press reached first, and the last key or pointer press: focus
  // that a script moves away from that element later, with no new input, is kept with its time.
  let pressTarget: Element | null = null;
  let lastInputAt = 0;
  // Node.contains stops at shadow roots: a host that hands focus to its own shadow content is
  // still focus staying inside the element Tab reached.
  const within = (outer: Node, inner: Node): boolean => {
    for (let n: Node | null = inner; n; n = n.parentNode ?? (n as ShadowRoot).host ?? null) {
      if (n === outer) return true;
    }
    return false;
  };
  const noteLateFocus = (t: Element) => {
    if (engineArmed || !lateOpen || late.length >= maxLate || !pressTarget) return;
    if (t === pressTarget || within(pressTarget, t) || within(t, pressTarget)) return;
    if (t.hasAttribute('data-clear-a11y-sentinel')) return;
    const at = now();
    if (at - lastInputAt <= inputGapMs || at - pressAt > focusSettleMs) return;
    late.push({ kind: 'focus-moved', at });
  };
  for (const type of ['keydown', 'pointerdown'] as const) {
    window.addEventListener(
      type,
      () => {
        lastInputAt = now();
      },
      true,
    );
  }
  /** Logs a change now, or keeps it with its time for the settle window. */
  const record = (kind: RecordedLate['kind'], log: () => void) => {
    if (inFocus || engineArmed) {
      log();
      return;
    }
    if (lateOpen && late.length < maxLate) late.push({ kind, at: now() });
  };
  const clear = () => {
    observer.takeRecords();
    touched = 0;
    before = null;
    focused = [];
    opened = [];
    submitted = [];
    navigated = [];
    routes = [];
    unload = false;
    modalsBefore = modals();
  };
  const arm = (engine: boolean) => {
    clear();
    pressAt = now();
    engineArmed = engine;
    if (engine) pressTarget = null;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab') {
        arm(false);
        pressTarget = null;
        // The page as it is before focus moves: what the press changes is measured against it.
        try {
          before = snapshot();
        } catch {
          before = null;
        }
      }
    },
    true,
  );
  const onFocus = (e: Event) => {
    const t = e.composedPath()[0] ?? e.target;
    if (!(t instanceof Element) || t.hasAttribute('data-clear-a11y-sentinel')) return;
    if (!engineArmed) {
      if (!pressTarget) pressTarget = t;
      else noteLateFocus(t);
    }
    if (focused[focused.length - 1] !== t) focused.push(t);
  };
  document.addEventListener('focusin', onFocus, true);
  // `focus` too, captured on window so it runs before the page's own handler: when a `focus`
  // handler moves or removes focus, Chromium never fires `focusin` for the element Tab reached.
  window.addEventListener(
    'focus',
    (e) => {
      if (e.target instanceof Element) {
        inFocus = true;
        // `focusin` is skipped when a handler moves focus away: end it with the next task.
        setTimeout(() => {
          inFocus = false;
        }, 0);
      }
      onFocus(e);
    },
    true,
  );
  // `focusin` bubbles to window after the page's `focus` and `focusin` handlers have run.
  window.addEventListener('focusin', () => {
    inFocus = false;
  });
  document.addEventListener(
    'submit',
    (e) => {
      if (e.target instanceof Element) submitted.push(h.selector(e.target));
    },
    true,
  );
  const recordRoute = (from: string, to: string, via: RouteChange['via']) => {
    // A change of only the #hash is in-page navigation: not kept at all.
    if (strip(from) === strip(to)) return;
    record('route-change', () => routes.push({ from, to, via }));
  };
  // The Navigation API reports where a navigation goes, synchronously, while the press is still
  // being handled (Chromium). Same-document ones are the history API: pushState, replaceState,
  // Back and Forward.
  const nav = (window as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigate', (e) => {
    const event = e as Event & {
      destination?: { url: string; sameDocument: boolean };
      navigationType?: string;
    };
    const dest = event.destination;
    if (!dest) return;
    if (!dest.sameDocument) {
      record('navigation', () => navigated.push(dest.url));
      return;
    }
    const type = event.navigationType;
    const via =
      type === 'replace' || type === 'traverse' || type === 'reload' ? type : ('push' as const);
    recordRoute(location.href, dest.url, via);
  });
  if (!nav) {
    // No Navigation API: a navigation is known from `beforeunload` (and the route sees where it
    // went), whenever it starts.
    window.addEventListener('beforeunload', () => {
      unload = true;
    });
    // Wrap the history methods and listen for Back and Forward.
    let last = location.href;
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = history[method];
      history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
        const from = location.href;
        original.apply(this, args);
        last = location.href;
        recordRoute(from, location.href, method === 'pushState' ? 'push' : 'replace');
      };
    }
    window.addEventListener('popstate', () => {
      const from = last;
      last = location.href;
      recordRoute(from, location.href, 'traverse');
    });
  }
  // Record instead of opening: no real window, no request to the site. A page's own global
  // `open` stays: calling it opens no window.
  if (limits.replaceOpen) {
    const recorder = function (url?: string | URL): WindowProxy | null {
      record('new-window', () => opened.push(url === undefined ? '' : String(url)));
      return null;
    };
    Object.defineProperty(recorder, '__ca11yOpenStub', { value: true });
    window.open = recorder;
  }
  window.__ca11yContextWatch = {
    reset: clear,
    arm: () => arm(true),
    takeLate() {
      lateOpen = false;
      return late.splice(0, late.length);
    },
    take() {
      const active = h.deepActive();
      const final = !active;
      const first = focused[0];
      const related =
        !!first && !!active && !final && (within(first, active) || within(active, first));
      const current = modals();
      // A focus trap that listens for `focus` itself (no sentinels) pulls focus back into a modal
      // that was already open when Tab left it: the trap working, not a change of context.
      const heldByModal =
        !!first &&
        !!active &&
        Array.from(current).some(
          (d) => modalsBefore.has(d) && within(d, active) && !within(d, first),
        );
      tally(observer.takeRecords());
      let view: ViewObservation | undefined;
      if (
        before &&
        first &&
        viewReads < maxViewReads &&
        (touched >= minTouched || routes.length > 0)
      ) {
        viewReads++;
        try {
          view = { before, after: snapshot(), owned: ownedKeys(first) };
        } catch {
          view = undefined;
        }
      }
      const log: RecorderLog = {
        focused: focused.map((el) => ({ selector: h.deepSelector(el), tiny: isTiny(el) })),
        finalSelector: final || !active ? null : h.deepSelector(active),
        finalRelated: related,
        finalHeldByModal: heldByModal,
        windowsOpened: opened,
        submitted,
        modalsOpened: Array.from(current)
          .filter((d) => !modalsBefore.has(d))
          .map((d) => h.selector(d)),
        navigated,
        routes,
        unload,
        pressAt,
        ...(view ? { view } : {}),
      };
      clear();
      return log;
    },
  };
}

function takeLog(): RecorderLog | null {
  return window.__ca11yContextWatch?.take() ?? null;
}

function resetLog(): void {
  window.__ca11yContextWatch?.reset();
}

function armLog(): void {
  window.__ca11yContextWatch?.arm();
}

function takeLateLog(): RecordedLate[] {
  return window.__ca11yContextWatch?.takeLate() ?? [];
}

function blurActive(): void {
  const active = window.__clearA11y?.deepActive() ?? document.activeElement;
  if (active instanceof HTMLElement || active instanceof SVGElement) active.blur();
}

function focusBySelector(selector: string): boolean {
  const el = window.__clearA11y?.query(selector);
  if (!(el instanceof HTMLElement || el instanceof SVGElement)) return false;
  el.focus({ preventScroll: true });
  return true;
}

function putBackUrl(url: string): void {
  const strip = (href: string): string => href.split('#')[0] ?? href;
  if (strip(location.href) === strip(url)) return;
  history.replaceState(history.state, '', url);
}

/** Most time spent waiting for the route to report a navigation the page announced. */
const NAV_WAIT_MS = 300;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Most `focus` and `focusin` handlers read by `readFocusMovers`. */
const MAX_FOCUS_HANDLERS = 200;

/** Called on a handler function (as `this`): its source text, or '' for a listener object. */
const HANDLER_SOURCE = `function (max) {
  try {
    return Function.prototype.toString.call(this).slice(0, max);
  } catch (e) {
    return '';
  }
}`;

/** Called on a listener's node (as `this`): its deep selector, or '' for the page itself. */
const NODE_SELECTOR = `function () {
  if (!(this instanceof Element) || this === document.body || this === document.documentElement)
    return '';
  const h = window.__clearA11y;
  return h ? h.deepSelector(this) : '';
}`;

/**
 * The elements with their own `focus` or `focusin` listener whose handler moves focus
 * (`handlerMovesFocus`), by deep selector: the selectors the walk's presses use. Read once after
 * the walk through the DevTools protocol (`DOMDebugger.getEventListeners` over the whole tree,
 * shadow roots included), at most `MAX_FOCUS_HANDLERS` handlers. Listeners on `window`,
 * `document`, `<html>` and `<body>` are left out: they react to focus anywhere.
 */
export async function readFocusMovers(page: Page): Promise<Set<string>> {
  const out = new Set<string>();
  const cdp = await getCdpSession(page);
  const objectGroup = 'clear-a11y-focus-handlers';
  try {
    const docRead = await readDocumentListeners(cdp, { objectGroup });
    if (!docRead) return out;
    let read = 0;
    for (const l of docRead.listeners) {
      if (l.type !== 'focus' && l.type !== 'focusin') continue;
      if (l.backendNodeId === undefined || !l.handler?.objectId) continue;
      if (read >= MAX_FOCUS_HANDLERS) break;
      read += 1;
      const { result: src } = await cdp
        .send('Runtime.callFunctionOn', {
          objectId: l.handler.objectId,
          functionDeclaration: HANDLER_SOURCE,
          arguments: [{ value: MAX_FOCUS_HANDLER_SOURCE }],
          returnByValue: true,
        })
        .catch(() => ({ result: { value: '' } }));
      if (typeof src.value !== 'string' || !handlerMovesFocus(src.value)) continue;
      const { object } = await cdp
        .send('DOM.resolveNode', { backendNodeId: l.backendNodeId, objectGroup })
        .catch(() => ({ object: undefined }));
      if (!object?.objectId) continue;
      const { result: sel } = await cdp
        .send('Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration: NODE_SELECTOR,
          returnByValue: true,
        })
        .catch(() => ({ result: { value: '' } }));
      if (typeof sel.value === 'string' && sel.value) out.add(sel.value);
    }
    return out;
  } finally {
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup }).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
}

/** Starts watching. Call after the page (and any state) is loaded, right before the walk. */
export async function startContextWatch(page: Page): Promise<ContextWatch> {
  const startUrl = page.url();
  const navigations: string[] = [];
  const handler: Parameters<Page['route']>[1] = async (route) => {
    const req = route.request();
    let mainFrame = false;
    try {
      mainFrame = req.frame() === page.mainFrame();
    } catch {
      // Service worker requests have no frame.
    }
    // Every main-frame navigation from here on is started by the page (the engine itself never
    // navigates once the watch runs): keep the page, including a reload of the same URL.
    if (req.isNavigationRequest() && mainFrame) {
      navigations.push(req.url());
      await route.fulfill({ status: 204, body: '' }).catch(() => undefined);
      return;
    }
    await route.fallback().catch(() => undefined);
  };
  // A window opened another way than `window.open()` (a `target="_blank"` link or form a script
  // clicks or submits) is real: close it at once. Popups are timed here, so they are confirmed
  // like other late changes and never blamed on the press being read when the event arrives.
  const popupsNow: string[] = [];
  const popupEvents: LateEvent[] = [];
  let lateOpen = true;
  const onPopup = (popup: Page) => {
    popupsNow.push(popup.url());
    if (lateOpen && popupEvents.length < MAX_LATE) {
      popupEvents.push({
        kind: 'new-window',
        at: Date.now(),
        windowMs: SETTLE_MS + POPUP_LATENCY_MS,
      });
    }
    void popup.close().catch(() => undefined);
  };
  const presses: PressWindow[] = [];
  await page.route('**/*', handler);
  page.on('popup', onPopup);
  await page.evaluate(installContextRecorder, {
    replaceOpen: await openIsReplaceable(page),
    maxLate: MAX_LATE,
    focusSettleMs: FOCUS_SETTLE_MS,
    inputGapMs: INPUT_GAP_MS,
    minTouched: MIN_TOUCHED,
    maxSnapshot: MAX_SNAPSHOT,
    maxViewReads: MAX_VIEW_READS,
  });

  const toPress = async (log: RecorderLog, popups: string[]): Promise<FocusPressInput> => {
    let navs = log.navigated;
    if (!navs.length && log.unload) {
      // No Navigation API: fall back to what the route saw. The page announced a navigation
      // (beforeunload); the request may not have reached the route yet.
      const until = Date.now() + NAV_WAIT_MS;
      while (navigations.length === 0 && Date.now() < until) await sleep(20);
      navs = navigations.slice(-1);
    }
    // Requests seen by the route are only a fallback; ones started by the engine's own refocus
    // between presses (focus-indicator check) must never be blamed on the next stop.
    navigations.length = 0;
    return {
      focused: log.focused,
      finalSelector: log.finalSelector,
      finalRelated: log.finalRelated,
      finalHeldByModal: log.finalHeldByModal,
      navigations: navs,
      windowsOpened: [...log.windowsOpened, ...popups],
      submitted: log.submitted,
      modalsOpened: log.modalsOpened,
      routeChanges: log.routes,
      ...(log.view ? { view: measureViewChange(log.view) } : {}),
    };
  };

  /** Starts a press of the engine's own: nothing from before it counts. */
  const arm = async () => {
    await page.evaluate(armLog).catch(() => undefined);
    navigations.length = 0;
    popupsNow.length = 0;
  };

  return {
    async take() {
      const log = await page.evaluate(takeLog).catch(() => null);
      if (!log) return null;
      const first = log.focused[0];
      // Popups from the walk are confirmed later: the event may come after the next press.
      popupsNow.length = 0;
      const press = await toPress(log, []);
      if (first) {
        const routeChanged = log.routes.some(isRouteChange);
        presses.push({
          trigger: first.selector,
          pressAt: log.pressAt,
          ...(routeChanged ? { routeChanged: true } : {}),
          ...(first.tiny ? { tiny: true } : {}),
          // What the route change did on screen goes to the confirmation (`detectSettledChange`).
          ...(routeChanged && press.view ? { view: press.view } : {}),
        });
      }
      return press;
    },
    async discard() {
      await page.evaluate(resetLog).catch(() => undefined);
      navigations.length = 0;
    },
    async late() {
      lateOpen = false;
      const recorded = await page.evaluate(takeLateLog).catch(() => []);
      const events: LateEvent[] = [
        ...recorded.map((e) => ({
          kind: e.kind,
          at: e.at,
          windowMs: e.kind === 'focus-moved' ? FOCUS_SETTLE_MS : SETTLE_MS,
        })),
        ...popupEvents,
      ];
      return { presses: presses.slice(), events };
    },
    async background(waitMs) {
      await page.evaluate(blurActive).catch(() => undefined);
      await arm();
      await sleep(waitMs);
      const log = await page.evaluate(takeLog).catch(() => null);
      return log ? toPress(log, popupsNow.splice(0)) : null;
    },
    async confirm(selector, waitMs) {
      await page.evaluate(blurActive).catch(() => undefined);
      await arm();
      const found = await page.evaluate(focusBySelector, selector).catch(() => false);
      if (!found) return null;
      await sleep(waitMs);
      const log = await page.evaluate(takeLog).catch(() => null);
      return log ? toPress(log, popupsNow.splice(0)) : null;
    },
    async restoreUrl() {
      await page.evaluate(putBackUrl, startUrl).catch(() => undefined);
    },
    async stop() {
      await page.evaluate(putBackUrl, startUrl).catch(() => undefined);
      page.off('popup', onPopup);
      await page.unroute('**/*', handler).catch(() => undefined);
    },
  };
}
