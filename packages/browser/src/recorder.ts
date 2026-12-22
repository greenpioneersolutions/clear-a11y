/**
 * Announcement recorder. Installed with `page.addInitScript` before the page's own scripts run,
 * so it sees every DOM change the way a screen reader's live-region handling would. Used by
 * engine-at's probes and by the screen-reader persona in `@clear-a11y/ai`, so it lives here.
 *
 * `installAtRecorder` runs inside the page: it must be self-contained (no imports, no closures
 * over module scope). Everything it returns is plain JSON.
 */

export type Politeness = 'polite' | 'assertive';

export interface Announcement {
  politeness: Politeness;
  /** The live region's whole text after the change. */
  text: string;
  selector: string;
  /**
   * What a screen reader would read: the whole region when it is atomic (`aria-atomic="true"`,
   * or `role=status`/`role=alert`), otherwise only the text that was added or changed. Empty when
   * the change only removed text. Absent from recorders older than this field.
   */
  spoken?: string;
  /**
   * The region was not rendered when it changed (`display: none`, `visibility: hidden`, the
   * `hidden` attribute, or inside `aria-hidden="true"`), so nothing is spoken. Visually hidden
   * regions (clipped to 1px, the `sr-only` pattern) are rendered and still speak.
   */
  hidden?: boolean;
  /**
   * Every changed piece sits inside running text of the region (a number or word between other
   * text, as in "You have <span>3</span> items"), not a whole entry of its own. With a
   * non-atomic region, a screen reader then reads that piece without the words around it.
   */
  inSentence?: boolean;
}

export interface InsertedRegion {
  selector: string;
  text: string;
  politeness: Politeness;
}

/** An element whose text changed (or that appeared) outside any live region. */
export interface ChangedElement {
  selector: string;
  text: string;
  /** Inside, or containing, a dialog, menu, listbox or tooltip. */
  isPopup: boolean;
  /** Contains links, buttons or form fields: new UI, not a message. */
  hasFocusable: boolean;
  /** Inside the control that was activated (its own label changed). */
  insideTrigger: boolean;
  /** Inside a live region (announced). */
  inLiveRegion: boolean;
  /** The focused element is this element or inside it. */
  hasFocus: boolean;
}

export type FocusKind = 'body' | 'trigger' | 'field' | 'control' | 'other';

export interface FocusInfo {
  before: string | null;
  after: string | null;
  kind: FocusKind;
}

export interface ProbeReport {
  announcements: Announcement[];
  insertedWithContent: InsertedRegion[];
  /** Elements whose visible text changed, outside live regions. */
  changedText: ChangedElement[];
  /** Elements that became visible (topmost only). */
  shown: ChangedElement[];
  /** Elements that became hidden or were removed (topmost only; removed ones have no selector). */
  hidden: ChangedElement[];
  /** True when the previous probe was undone: what it showed is hidden again and what it hid is shown again. */
  reverted: boolean;
  focus: FocusInfo;
  /** A form submitted natively (the page did not handle it); the recorder blocked the navigation. */
  nativeSubmit: boolean;
  /**
   * The accessible description of the control acted on, and of the element focused after the
   * action when that is another one: each `aria-description`, and the text each `aria-describedby`
   * element had before the action. A screen reader reads it with the control, so a message that is
   * this text was told to the user. Absent from recorders older than this field.
   */
  descriptions?: string[];
}

export interface AtRecorderMarkOptions {
  /**
   * Let a form the page doesn't handle submit natively (and navigate) instead of blocking it.
   * Engine probes block it so they stay on the document; checks inside a user's own test (the
   * Playwright fixture's status check) must never change what the test's action does.
   */
  keepSubmits?: boolean;
}

export interface AtRecorder {
  mark(trigger?: Element | null, options?: AtRecorderMarkOptions): void;
  quiet(quietMs: number, maxMs: number): Promise<void>;
  report(): ProbeReport;
}

declare global {
  interface Window {
    __clearA11yAt?: AtRecorder;
  }
}

export function installAtRecorder(): void {
  if (window.__clearA11yAt) return;

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR']);
  const FOCUSABLE =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, iframe, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const POPUP =
    'dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox], [role=tooltip], [role=tree], [role=grid]';
  const LIVE = '[aria-live], [role=status], [role=alert], [role=log], output';
  const MAX_ELEMENTS = 4000;

  const politenessOf = (el: Element): 'polite' | 'assertive' | 'off' | null => {
    const live = el.getAttribute('aria-live');
    if (live === 'polite' || live === 'assertive' || live === 'off') return live;
    const role = el.getAttribute('role');
    if (role === 'status' || role === 'log') return 'polite';
    if (role === 'alert') return 'assertive';
    if (el.tagName === 'OUTPUT') return 'polite';
    return null;
  };
  const liveRegionOf = (node: Node | null) => {
    let el: Element | null =
      node && node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : (node?.parentElement ?? null);
    while (el) {
      const p = politenessOf(el);
      if (p === 'off') return null;
      if (p) return { el, politeness: p };
      el = el.parentElement;
    }
    return null;
  };
  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const visible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    const he = el as HTMLElement & {
      checkVisibility?: (o: Record<string, boolean>) => boolean;
    };
    if (he.checkVisibility && !he.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const selector = (el: Element): string =>
    el.isConnected && window.__clearA11y ? window.__clearA11y.selector(el) : '';
  const elementsOf = (): Element[] =>
    Array.from(document.body ? document.body.getElementsByTagName('*') : [])
      .filter((e) => !SKIP_TAGS.has(e.tagName))
      .slice(0, MAX_ELEMENTS);
  const topmost = (els: Element[]): Element[] => {
    const set = new Set(els);
    return els.filter((e) => {
      for (let p = e.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
      return true;
    });
  };

  /** Not rendered, so assistive technology ignores it (unlike the 1px `sr-only` pattern). */
  const unrendered = (el: Element): boolean => {
    if (!el.isConnected || el.closest('[aria-hidden=true]')) return true;
    const he = el as HTMLElement & { checkVisibility?: (o?: Record<string, boolean>) => boolean };
    if (he.checkVisibility) return !he.checkVisibility({ checkVisibilityCSS: true });
    return getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden';
  };
  /** `aria-atomic` from the changed node up to the region; status and alert are atomic by default. */
  const atomic = (region: Element, changed: Node): boolean => {
    let el: Element | null =
      changed.nodeType === Node.ELEMENT_NODE ? (changed as Element) : changed.parentElement;
    for (; el; el = el.parentElement) {
      const a = el.getAttribute('aria-atomic');
      if (a === 'true' || a === 'false') return a === 'true';
      if (el === region) break;
    }
    const role = region.getAttribute('role');
    return role === 'status' || role === 'alert';
  };
  const squash = (t: string) => t.replace(/\s+/g, ' ').trim();
  /** The changed node (or the inline element holding it) has readable text right beside it. */
  const inSentence = (region: Element, changed: Node): boolean => {
    let node: Node = changed;
    if (changed.nodeType === Node.TEXT_NODE && changed.parentElement !== region)
      node = changed.parentElement ?? changed;
    const readable = (n: Node | null) =>
      !!n && n.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(n.textContent ?? '');
    for (let n = node.previousSibling; n; n = n.previousSibling) if (readable(n)) return true;
    for (let n = node.nextSibling; n; n = n.nextSibling) if (readable(n)) return true;
    return false;
  };

  const state = {
    armed: false,
    lastMutation: 0,
    announcements: [] as Array<{
      politeness: 'polite' | 'assertive';
      text: string;
      el: Element;
      spoken: string;
      hidden: boolean;
      inSentence: boolean;
    }>,
    inserted: [] as Array<{ politeness: 'polite' | 'assertive'; text: string; el: Element }>,
    changed: [] as Element[],
    snapshot: new Map<Element, boolean>(),
    /** Text of every element when the probe started, to tell real changes from re-render churn. */
    textAtMark: new Map<Element, string>(),
    trigger: null as Element | null,
    focusBefore: null as Element | null,
    lastShown: [] as Element[],
    lastHidden: [] as Element[],
    prevShown: [] as Element[],
    prevHidden: [] as Element[],
    nativeSubmit: false,
    /** Native submits are let through (`AtRecorderMarkOptions.keepSubmits`). */
    keepSubmits: false,
    /** The trigger's accessible description when the probe started. */
    descriptions: [] as string[],
  };

  const observer = new MutationObserver((records) => {
    if (!state.armed) return;
    state.lastMutation = performance.now();
    const addedRegions: Element[] = [];
    // Pass 1: live regions inserted in this batch. Screen readers only announce changes to
    // regions that already exist; a region inserted with its message is usually silent
    // (role=alert is the exception: browsers fire an alert event on insertion).
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n.nodeType !== Node.ELEMENT_NODE) continue;
        const el = n as Element;
        const regions = [el, ...Array.from(el.querySelectorAll(LIVE))].filter((e) => {
          const p = politenessOf(e);
          return p === 'polite' || p === 'assertive';
        });
        for (const reg of regions) {
          addedRegions.push(reg);
          const t = text(reg);
          if (!t) continue;
          const politeness = politenessOf(reg) as 'polite' | 'assertive';
          if (reg.getAttribute('role') === 'alert')
            state.announcements.push({
              politeness: 'assertive',
              text: t,
              el: reg,
              spoken: t,
              hidden: unrendered(reg),
              inSentence: false,
            });
          else state.inserted.push({ politeness, text: t, el: reg });
        }
      }
    }
    // Pass 2: text changes. Inside an existing live region: announced. Elsewhere: silent.
    // Per region in this batch: the text a screen reader would read (all of it when atomic,
    // otherwise only what was added or changed).
    const announced = new Map<
      Element,
      { politeness: 'polite' | 'assertive'; parts: string[]; whole: boolean; sentence: boolean }
    >();
    for (const r of records) {
      const live = liveRegionOf(r.target);
      if (live) {
        if (addedRegions.some((a) => a === live.el || a.contains(live.el) || live.el.contains(a)))
          continue;
        let entry = announced.get(live.el);
        if (!entry) {
          entry = {
            politeness: live.politeness as 'polite' | 'assertive',
            parts: [],
            whole: false,
            sentence: true,
          };
          announced.set(live.el, entry);
        }
        if (atomic(live.el, r.target)) entry.whole = true;
        else if (r.type === 'characterData') {
          entry.parts.push(r.target.textContent ?? '');
          entry.sentence &&= inSentence(live.el, r.target);
        } else
          for (const n of Array.from(r.addedNodes)) {
            if (!(n.textContent ?? '').trim()) continue;
            entry.parts.push(n.textContent ?? '');
            entry.sentence &&= inSentence(live.el, n);
          }
        continue;
      }
      if (r.type === 'characterData') {
        if (r.target.parentElement) state.changed.push(r.target.parentElement);
        continue;
      }
      for (const n of Array.from(r.addedNodes)) {
        if (n.nodeType === Node.ELEMENT_NODE) state.changed.push(n as Element);
        else if (n.nodeType === Node.TEXT_NODE && r.target.nodeType === Node.ELEMENT_NODE)
          state.changed.push(r.target as Element);
      }
    }
    for (const [el, entry] of announced) {
      const t = text(el);
      if (!t) continue;
      state.announcements.push({
        politeness: entry.politeness,
        text: t,
        el,
        spoken: entry.whole ? t : squash(entry.parts.join(' ')).slice(0, 300),
        hidden: unrendered(el),
        inSentence: !entry.whole && entry.parts.length > 0 && entry.sentence,
      });
    }
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true });

  window.addEventListener('submit', (event) => {
    if (!state.armed || event.defaultPrevented) return;
    // The page did not handle the submit itself. Block the navigation so the probe stays on
    // this document; server-side validation can't be observed here anyway. A user's own test
    // (`keepSubmits`) keeps its submit: only the report notes it.
    if (!state.keepSubmits) event.preventDefault();
    state.nativeSubmit = true;
  });

  const describe = (el: Element, focused: Element | null) => {
    // Inside a live region, or wrapping one (an inserted region shows up as its container).
    const inLive =
      liveRegionOf(el) !== null ||
      Array.from(el.querySelectorAll(LIVE)).some((r) => {
        const p = politenessOf(r);
        return (p === 'polite' || p === 'assertive') && text(r) !== '';
      });
    return {
      selector: selector(el),
      text: text(el),
      isPopup: el.closest(POPUP) !== null || el.querySelector(POPUP) !== null,
      hasFocusable: el.matches(FOCUSABLE) || el.querySelector(FOCUSABLE) !== null,
      insideTrigger: !!state.trigger && (state.trigger === el || state.trigger.contains(el)),
      inLiveRegion: inLive,
      hasFocus: !!focused && (focused === el || el.contains(focused)),
    };
  };

  /**
   * True when the element (or, for an element created during the probe, its nearest ancestor
   * that already existed) shows the same text as before the probe. Frameworks such as Preact
   * and React rewrite text nodes on every render ("0" -> "0", "" -> ""): that is not a message.
   */
  const unchangedSinceMark = (el: Element): boolean => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const before = state.textAtMark.get(n);
      if (before !== undefined) return before === text(n);
    }
    return false;
  };

  /**
   * The parts of an element's accessible description: its `aria-description`, and the text of each
   * `aria-describedby` element (hidden ones too, as in the description computation). With
   * `atMark`, only text those elements had when the probe started: text written into them during
   * the action is not read with the control.
   */
  const descriptionsOf = (el: Element | null, atMark: boolean): string[] => {
    if (!el) return [];
    const out: string[] = [];
    const own = squash(el.getAttribute('aria-description') ?? '').slice(0, 300);
    if (own) out.push(own);
    for (const id of (el.getAttribute('aria-describedby') ?? '').split(/\s+/)) {
      const ref = id ? document.getElementById(id) : null;
      if (!ref) continue;
      const t = atMark ? state.textAtMark.get(ref) : text(ref);
      if (t) out.push(t);
    }
    return out;
  };

  const focusKind = (el: Element | null): FocusKind => {
    if (!el || el === document.body || el === document.documentElement) return 'body';
    if (state.trigger && el === state.trigger) return 'trigger';
    if (
      el.matches('textarea, select, input:not([type=submit]):not([type=button]):not([type=reset])')
    )
      return 'field';
    if (el.matches('a[href], button, input, summary, [role=button], [role=link]')) return 'control';
    return 'other';
  };

  const recorder: AtRecorder = {
    mark(trigger, options) {
      state.keepSubmits = options?.keepSubmits === true;
      state.prevShown = state.lastShown;
      state.prevHidden = state.lastHidden;
      state.announcements = [];
      state.inserted = [];
      state.changed = [];
      state.nativeSubmit = false;
      state.trigger = trigger ?? null;
      state.focusBefore = document.activeElement;
      const els = elementsOf();
      state.snapshot = new Map(els.map((e) => [e, visible(e)]));
      state.textAtMark = new Map(els.map((e) => [e, text(e)]));
      state.descriptions = descriptionsOf(state.trigger, false);
      state.lastMutation = performance.now();
      state.armed = true;
    },
    quiet(quietMs, maxMs) {
      const start = performance.now();
      return new Promise<void>((resolve) => {
        const tick = () => {
          const now = performance.now();
          if (
            now - start >= maxMs ||
            (now - start >= quietMs && now - state.lastMutation >= quietMs)
          )
            resolve();
          else setTimeout(tick, 25);
        };
        tick();
      });
    },
    report() {
      const focused = document.activeElement;
      const now = elementsOf();
      const shownEls = topmost(
        now.filter(
          (e) =>
            visible(e) &&
            state.snapshot.get(e) !== true &&
            text(e) !== '' &&
            // Shown again after being hidden counts; a re-created copy of unchanged text doesn't.
            (state.snapshot.has(e) || !unchangedSinceMark(e)),
        ),
      );
      const hiddenEls = topmost(
        Array.from(state.snapshot.entries())
          .filter(([e, was]) => was && !visible(e))
          .map(([e]) => e),
      );
      // Undone means both halves are undone: what was shown is hidden again AND what was hidden is
      // shown again. A carousel's Next button (A -> B, then B -> C) hides what it showed but never
      // brings A back, so it is not a toggle.
      const reverted =
        state.prevShown.length + state.prevHidden.length > 0 &&
        state.prevShown.every((e) => !visible(e)) &&
        state.prevHidden.every((e) => visible(e));
      state.lastShown = shownEls;
      state.lastHidden = hiddenEls;
      const changed = topmost(
        Array.from(new Set(state.changed)).filter(
          (e) => e.isConnected && visible(e) && text(e) && !unchangedSinceMark(e),
        ),
      );
      const out: ProbeReport = {
        announcements: state.announcements.map((a) => ({
          politeness: a.politeness,
          text: a.text,
          selector: selector(a.el),
          spoken: a.spoken,
          hidden: a.hidden,
          inSentence: a.inSentence,
        })),
        insertedWithContent: state.inserted
          .filter((a) => a.el.isConnected)
          .map((a) => ({ politeness: a.politeness, text: a.text, selector: selector(a.el) })),
        changedText: changed.map((e) => describe(e, focused)),
        shown: shownEls.map((e) => describe(e, focused)),
        hidden: hiddenEls.map((e) => describe(e, focused)),
        reverted,
        focus: {
          before: state.focusBefore ? selector(state.focusBefore) : null,
          after: focused ? selector(focused) : null,
          kind: focusKind(focused),
        },
        nativeSubmit: state.nativeSubmit,
        descriptions: [
          ...state.descriptions,
          ...(focused && focused !== state.trigger && focused !== state.focusBefore
            ? descriptionsOf(focused, true)
            : []),
        ],
      };
      state.armed = false;
      return out;
    },
  };
  Object.defineProperty(window, '__clearA11yAt', { value: recorder, configurable: true });
}
