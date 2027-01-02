import type { PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  detectTimedMessageNotAnnounced,
  timedMessageNotAnnouncedRule,
  type TimedAnnouncement,
  type TimedChange,
  type TimedSilentMessage,
} from '../rules/timed-message-not-announced.js';
import { formatAnnouncements, heardAnnouncements } from './announcements.js';
import type { AtConfig } from './config.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';
import { judgePoliteness } from './status-messages.js';

/** What the timed-message watcher saw between the load event and the end of its window. */
export interface TimedReport {
  /** The load event fired while the watcher was installed (otherwise nothing was watched). */
  loaded: boolean;
  /** Elements page timers showed or changed, first seen first. */
  changes: TimedChange[];
  /** What page timers made live regions announce, in order. */
  announcements: TimedAnnouncement[];
}

export interface TimedWatcher {
  /**
   * Resolves once no page timer is due to fire before the end of the window (`windowMs` after the
   * load event), or after `maxMs` at most.
   */
  settle(maxMs: number): Promise<void>;
  report(): TimedReport;
}

declare global {
  interface Window {
    __clearA11yTimed?: TimedWatcher;
  }
}

/**
 * Runs in the page before its own scripts (`page.addInitScript`): self-contained, no imports,
 * plain JSON results. Wraps `setTimeout` and `setInterval` so it knows when a page timer's
 * callback runs (a timeout of 100 ms or more, any interval of 100 ms or more, and any timer
 * started inside one of those), and from the load event until `windowMs` later takes the DOM
 * changes each such callback made, synchronously, with `MutationObserver.takeRecords()` right
 * after it returns, plus what the microtasks right after it change (a framework rendering the
 * state the timer set). So a change is credited to a timer only when the timer's own code made it:
 * the page's first render, network responses and framework scheduling (0 ms timeouts) are not
 * timers. Changes inside a live region become announcements (with politeness, the text a screen
 * reader would read, and whether the region was rendered); changes elsewhere are recorded per
 * element when the element is visible with text afterwards and its text changed, it was added, or
 * it was hidden at load and shown now, with whether the timer added it and whether it holds
 * structure (headings, lists, several paragraphs), so a first render on a timer can be told apart. The observer stops 2 s after the window.
 */
export function installTimedMessageWatcher(windowMs: number): void {
  if (window.__clearA11yTimed) return;
  const MIN_DELAY = 100;
  const MAX_CHANGES = 200;
  const MAX_ANNOUNCEMENTS = 100;
  const MAX_ELEMENTS = 4000;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR']);
  const LIVE = '[aria-live], [role=status], [role=alert], [role=log], output';
  const FOCUSABLE =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, iframe, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const POPUP =
    'dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox], [role=tooltip], [role=tree], [role=grid], [popover]';
  /** A part of the page rather than a message: sectioning, lists, tables. */
  const STRUCTURE_SELF =
    'article, section, nav, header, footer, main, aside, form, table, ul, ol, dl';
  /** What a message doesn't contain: headings, lists, tables, media, forms (an icon is fine). */
  const STRUCTURE_INSIDE =
    'h1, h2, h3, h4, h5, h6, [role=heading], ul, ol, dl, table, picture, video, iframe, form, article, section';
  const PROGRESS =
    '[role="progressbar"], progress, [aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i], [id*="spinner" i], [id*="loader" i], [id*="loading" i]';
  const CAROUSEL =
    '[aria-roledescription~="carousel" i], [aria-roledescription~="slide" i], [class*="carousel" i], [class*="slideshow" i], [class*="slider" i], [class*="swiper" i], [class*="marquee" i], [class*="ticker" i], marquee';

  type Origin = { delay: number; interval: boolean };
  type Change = {
    el: Element;
    selector: string;
    text: string;
    lastText: string;
    at: number;
    appeared: boolean;
    inserted: boolean;
    structured: boolean;
    changes: number;
    origin: Origin;
    inLiveRegion: boolean;
    isPopup: boolean;
    hasFocusable: boolean;
    inCarousel: boolean;
    progressLike: boolean;
  };
  type Heard = {
    politeness: 'polite' | 'assertive';
    text: string;
    selector: string;
    spoken: string;
    hidden: boolean;
    inSentence: boolean;
    at: number;
    delay: number;
    interval: boolean;
  };

  const squash = (t: string) => t.replace(/\s+/g, ' ').trim();
  const text = (el: Element) => squash(el.textContent ?? '').slice(0, 300);
  const readable = (t: string) => /[\p{L}\p{N}]/u.test(t);
  const visible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    const he = el as HTMLElement & { checkVisibility?: (o: Record<string, boolean>) => boolean };
    if (he.checkVisibility && !he.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const unrendered = (el: Element): boolean => {
    if (!el.isConnected || el.closest('[aria-hidden=true]')) return true;
    const he = el as HTMLElement & { checkVisibility?: (o?: Record<string, boolean>) => boolean };
    if (he.checkVisibility) return !he.checkVisibility({ checkVisibilityCSS: true });
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
  };
  const selectorOf = (el: Element): string =>
    el.isConnected && window.__clearA11y ? window.__clearA11y.selector(el) : '';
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
    for (; el; el = el.parentElement) {
      const p = politenessOf(el);
      if (p === 'off') return null;
      if (p) return { el, politeness: p };
    }
    return null;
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
  const containsLive = (el: Element) =>
    Array.from(el.querySelectorAll(LIVE)).some((r) => {
      const p = politenessOf(r);
      return (p === 'polite' || p === 'assertive') && text(r) !== '';
    });

  const state = {
    loadAt: -1,
    stopped: false,
    /** The timer whose callback is running (or that started the one running). */
    current: null as Origin | null,
    /** The callback of the timer running now, to tell a timer that starts itself again. */
    currentHandler: null as unknown,
    /** The timer whose callback just ran, until the next task: its microtasks are its work. */
    afterTimer: null as Origin | null,
    /** Page timers not yet fired (intervals until their first run): when they fire. */
    pending: new Map<unknown, number>(),
    /** Whether each element was visible at load, updated when a timer changes it. */
    visibleBefore: new WeakMap<Element, boolean>(),
    changes: new Map<Element, Change>(),
    heard: [] as Heard[],
  };
  const watching = () =>
    state.loadAt >= 0 && !state.stopped && performance.now() - state.loadAt <= windowMs;

  const topmost = (els: Element[]): Element[] => {
    const set = new Set(els);
    return els.filter((e) => {
      for (let p = e.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
      return true;
    });
  };

  /** Records what one timer callback changed. */
  const credit = (records: MutationRecord[], origin: Origin) => {
    const now = performance.now() - state.loadAt;
    const added: Element[] = [];
    for (const r of records)
      for (const n of Array.from(r.addedNodes))
        if (n.nodeType === Node.ELEMENT_NODE) {
          const el = n as Element;
          for (const reg of [el, ...Array.from(el.querySelectorAll(LIVE))]) {
            const p = politenessOf(reg);
            if (p !== 'polite' && p !== 'assertive') continue;
            added.push(reg);
            const t = text(reg);
            // A role=alert inserted with its message is announced; other regions inserted with
            // content usually are not (at/live-region-inserted-with-content), and are left alone.
            if (t && reg.getAttribute('role') === 'alert' && state.heard.length < MAX_ANNOUNCEMENTS)
              state.heard.push({
                politeness: 'assertive',
                text: t,
                selector: selectorOf(reg),
                spoken: t,
                hidden: unrendered(reg),
                inSentence: false,
                at: Math.round(now),
                delay: origin.delay,
                interval: origin.interval,
              });
          }
        }
    const regions = new Map<
      Element,
      { politeness: 'polite' | 'assertive'; parts: string[]; whole: boolean }
    >();
    const touched: Array<{ el: Element; appeared: boolean; inserted: boolean }> = [];
    for (const r of records) {
      const live = liveRegionOf(r.target);
      if (live) {
        if (added.some((a) => a === live.el || a.contains(live.el) || live.el.contains(a)))
          continue;
        let entry = regions.get(live.el);
        if (!entry) {
          entry = {
            politeness: live.politeness as 'polite' | 'assertive',
            parts: [],
            whole: false,
          };
          regions.set(live.el, entry);
        }
        if (atomic(live.el, r.target)) entry.whole = true;
        else if (r.type === 'characterData') entry.parts.push(r.target.textContent ?? '');
        else for (const n of Array.from(r.addedNodes)) entry.parts.push(n.textContent ?? '');
        continue;
      }
      if (r.type === 'characterData') {
        const el = r.target.parentElement;
        if (el && squash(r.oldValue ?? '') !== squash(r.target.textContent ?? ''))
          touched.push({ el, appeared: false, inserted: false });
      } else if (r.type === 'attributes') {
        const el = r.target as Element;
        if (state.visibleBefore.get(el) === false)
          touched.push({ el, appeared: true, inserted: false });
      } else {
        const addedText = squash(
          Array.from(r.addedNodes)
            .map((n) => n.textContent ?? '')
            .join(' '),
        );
        const removedText = squash(
          Array.from(r.removedNodes)
            .map((n) => n.textContent ?? '')
            .join(' '),
        );
        // A re-render that puts back the same text is not a change.
        if (!addedText || addedText === removedText) continue;
        for (const n of Array.from(r.addedNodes)) {
          if (n.nodeType === Node.ELEMENT_NODE)
            touched.push({ el: n as Element, appeared: true, inserted: true });
          else if (n.nodeType === Node.TEXT_NODE && r.target.nodeType === Node.ELEMENT_NODE)
            touched.push({ el: r.target as Element, appeared: false, inserted: false });
        }
      }
    }
    for (const [el, entry] of regions) {
      const t = text(el);
      if (!t || state.heard.length >= MAX_ANNOUNCEMENTS) continue;
      state.heard.push({
        politeness: entry.politeness,
        text: t,
        selector: selectorOf(el),
        spoken: entry.whole ? t : squash(entry.parts.join(' ')).slice(0, 300),
        hidden: unrendered(el),
        inSentence: false,
        at: Math.round(now),
        delay: origin.delay,
        interval: origin.interval,
      });
    }
    const appearedEls = new Set(touched.filter((t) => t.appeared).map((t) => t.el));
    const insertedEls = new Set(touched.filter((t) => t.inserted).map((t) => t.el));
    for (const el of topmost(Array.from(new Set(touched.map((t) => t.el))))) {
      if (SKIP_TAGS.has(el.tagName) || el === document.body || !document.body?.contains(el))
        continue;
      const shown = visible(el);
      const t = text(el);
      const appeared = appearedEls.has(el) || state.visibleBefore.get(el) === false;
      state.visibleBefore.set(el, shown);
      if (!shown || !readable(t)) continue;
      // A change inside a message already recorded (the seconds of a countdown) is that
      // message changing again.
      let known = state.changes.get(el);
      for (let p = el.parentElement; !known && p; p = p.parentElement) known = state.changes.get(p);
      if (known) {
        const nowText = text(known.el);
        if (known.lastText !== nowText) {
          known.lastText = nowText;
          known.changes++;
        }
        continue;
      }
      if (state.changes.size >= MAX_CHANGES) continue;
      state.changes.set(el, {
        el,
        selector: selectorOf(el),
        text: t,
        lastText: t,
        at: Math.round(now),
        appeared,
        inserted: insertedEls.has(el),
        structured:
          el.matches(STRUCTURE_SELF) ||
          el.querySelector(STRUCTURE_INSIDE) !== null ||
          el.querySelectorAll('p').length > 1,
        changes: 1,
        origin,
        inLiveRegion: liveRegionOf(el) !== null || containsLive(el),
        isPopup: el.closest(POPUP) !== null || el.querySelector(POPUP) !== null,
        hasFocusable: el.matches(FOCUSABLE) || el.querySelector(FOCUSABLE) !== null,
        inCarousel: el.closest(CAROUSEL) !== null,
        progressLike: el.closest(PROGRESS) !== null || el.querySelector(PROGRESS) !== null,
      });
    }
  };

  // Changes a timer's callback made synchronously are taken in `run`. Frameworks (Preact, Vue,
  // React 18) render a state change from a timer in a microtask right after the callback: those
  // reach this callback while `afterTimer` is set, until the next task clears it. Changes at any
  // other time (first render, network responses, events) are not credited.
  const observer = new MutationObserver((records) => {
    const origin = state.afterTimer;
    if (!origin || !watching()) return;
    try {
      credit(records, origin);
    } catch {
      // Never let the watcher break the page.
    }
  });
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    state.afterTimer = null;
  };

  const origSetTimeout = window.setTimeout;
  const origSetInterval = window.setInterval;
  const origClearTimeout = window.clearTimeout;
  const origClearInterval = window.clearInterval;

  /**
   * The origin a new timer gets. Inside a timer callback it inherits the running timer's (a 0 ms
   * timeout there is still that timer's work); a callback that starts itself again (`function
   * tick() { ...; setTimeout(tick, 1000) }`) repeats like an interval. Elsewhere a timer of 100 ms
   * or more is a page timer of its own; shorter ones are scheduling, not timers.
   */
  const originOf = (handler: unknown, delay: unknown, interval: boolean): Origin | null => {
    if (state.current) {
      if (handler === state.currentHandler) state.current.interval = true;
      return state.current;
    }
    const d = typeof delay === 'number' && Number.isFinite(delay) ? delay : 0;
    return d >= MIN_DELAY ? { delay: Math.round(d), interval } : null;
  };
  /** Runs a page timer's callback and credits the DOM changes it made to the timer. */
  const run = (origin: Origin, handler: unknown, fn: () => unknown): unknown => {
    const watch = watching();
    // Whatever changed before this callback is not its work.
    if (watch) {
      state.afterTimer = null;
      observer.takeRecords();
    }
    const prev = state.current;
    const prevHandler = state.currentHandler;
    state.current = origin;
    state.currentHandler = handler;
    try {
      return fn();
    } finally {
      state.current = prev;
      state.currentHandler = prevHandler;
      if (watch) {
        try {
          credit(observer.takeRecords(), origin);
        } catch {
          // Never let the watcher break the page's timer.
        }
        state.afterTimer = origin;
        channel.port2.postMessage(0);
      }
    }
  };
  /** Schedules the timer, wrapping a page timer's callback so its changes are credited to it. */
  const wrapTimer = (
    args: unknown[],
    interval: boolean,
    schedule: (next: unknown[]) => unknown,
  ): unknown => {
    const [handler, delay] = args;
    const origin = originOf(handler, delay, interval);
    if (!origin || typeof handler !== 'function') return schedule(args);
    const timer: { id?: unknown } = {};
    const wrapped = function (this: unknown, ...a: unknown[]) {
      state.pending.delete(timer.id);
      return run(origin, handler, () => (handler as (...x: unknown[]) => unknown).apply(this, a));
    };
    timer.id = schedule([wrapped, ...args.slice(1)]);
    state.pending.set(timer.id, performance.now() + (typeof delay === 'number' ? delay : 0));
    return timer.id;
  };

  window.setTimeout = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    return wrapTimer(args, false, (next) =>
      origSetTimeout.apply(this, next as unknown as Parameters<typeof setTimeout>),
    );
  } as typeof setTimeout;
  window.setInterval = function (this: unknown, ...args: Parameters<typeof setInterval>) {
    return wrapTimer(args, true, (next) =>
      origSetInterval.apply(this, next as unknown as Parameters<typeof setInterval>),
    );
  } as typeof setInterval;
  window.clearTimeout = function (this: unknown, id?: number) {
    if (id !== undefined) state.pending.delete(id);
    return origClearTimeout.call(this, id);
  } as typeof clearTimeout;
  window.clearInterval = function (this: unknown, id?: number) {
    if (id !== undefined) state.pending.delete(id);
    return origClearInterval.call(this, id);
  } as typeof clearInterval;

  window.addEventListener('load', () => {
    const els = Array.from(document.body ? document.body.getElementsByTagName('*') : []);
    for (const el of els.slice(0, MAX_ELEMENTS))
      if (!SKIP_TAGS.has(el.tagName)) state.visibleBefore.set(el, visible(el));
    state.loadAt = performance.now();
    observer.observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      characterDataOldValue: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open'],
    });
    origSetTimeout(() => {
      state.stopped = true;
      observer.disconnect();
    }, windowMs + 2_000);
  });

  const watcher: TimedWatcher = {
    settle(maxMs) {
      const start = performance.now();
      return new Promise<void>((resolve) => {
        const tick = () => {
          const now = performance.now();
          const end = state.loadAt >= 0 ? state.loadAt + windowMs : now;
          // A timer's callback runs just after its time: allow 50 ms for it.
          const due = Array.from(state.pending.values()).some((at) => at + 50 > now && at <= end);
          if (now - start >= maxMs || now > end + 50 || !due) resolve();
          else origSetTimeout(tick, 25);
        };
        tick();
      });
    },
    report() {
      return {
        loaded: state.loadAt >= 0,
        changes: Array.from(state.changes.values()).map((c) => ({
          selector: c.selector || selectorOf(c.el),
          text: c.text,
          lastText: c.lastText,
          at: c.at,
          appeared: c.appeared,
          inserted: c.inserted,
          structured: c.structured,
          changes: c.changes,
          delay: c.origin.delay,
          interval: c.origin.interval,
          inLiveRegion: c.inLiveRegion,
          isPopup: c.isPopup,
          hasFocusable: c.hasFocusable,
          inCarousel: c.inCarousel,
          progressLike: c.progressLike,
        })),
        announcements: state.heard.map((h) => ({ ...h })),
      };
    },
  };
  Object.defineProperty(window, '__clearA11yTimed', { value: watcher, configurable: true });
}

const seconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/** Pure: the finding message for a timer-shown message nothing announced. */
export function timedMessageText(m: TimedSilentMessage, heard: string): string {
  const { change } = m;
  const shows = `About ${seconds(change.at)} after the page loaded, with no action from the user, a timer ${change.appeared ? 'shows' : 'changes text to'} ${quote(change.text)}`;
  const keeps = m.continuous ? ' and keeps updating it' : '';
  const why =
    m.reason === 'hidden-region'
      ? ', and the same text goes into a live region that is hidden (display: none, visibility: hidden or aria-hidden), which screen readers do not read'
      : m.reason === 'other-announced'
        ? `, but what screen readers announce (${heard.replace(/\n/g, '; ')}) does not say it`
        : ', but it is not in a live region';
  return `${shows}${keeps}${why}, so screen reader users are not told.`;
}

/** Pure: the yes/no question for a timer-shown message that only a number marks as a status. */
export function timedMessageQuestion(change: Pick<TimedChange, 'text'>): string {
  return `A timer shows ${quote(change.text)} on its own, and screen readers are not told. Is it a status message (a result, progress, a saved or expiring state) that screen reader users need to hear?`;
}

/**
 * Judges what page timers did after load, with no user action, for 4.1.3:
 * at/timed-message-not-announced for status-like text nothing announced, and
 * at/status-message-politeness for timer announcements whose urgency doesn't fit their politeness.
 */
export function judgeTimedMessages(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  report: TimedReport,
): Finding[] {
  if (!report.loaded) return [];
  const out: Finding[] = [];
  const heard = formatAnnouncements(heardAnnouncements(report.announcements));
  for (const m of detectTimedMessageNotAnnounced(report.changes, report.announcements)) {
    const { change } = m;
    out.push(
      atFinding(ctx, timedMessageNotAnnouncedRule, {
        selector: change.selector || 'body',
        tier: m.tier,
        confidence: m.tier === 'likely' ? (m.reason === 'other-announced' ? 0.6 : 0.7) : 0.5,
        message: timedMessageText(m, heard),
        ...(m.tier === 'needs-review' ? { question: timedMessageQuestion(change) } : {}),
        evidence: {
          announcement: formatAnnouncements(report.announcements),
          data: {
            trigger: 'timer',
            action: 'timer',
            text: change.text,
            ...(change.lastText !== change.text ? { lastText: change.lastText } : {}),
            reason: m.reason,
            shownAtMs: change.at,
            timerDelayMs: change.delay,
            interval: change.interval,
            changes: change.changes,
          },
        },
      }),
    );
  }
  out.push(
    ...judgePoliteness(ctx, report.announcements, {
      selector: 'body',
      kind: 'timer',
      phrase: 'With no action from the user, a timer on the page',
    }),
  );
  return out;
}

/** Longest the probe waits after load for page timers, beyond the window itself (ms). */
const SETTLE_MARGIN_MS = 250;

/**
 * Timer probe (default state, 4.1.3): loads the page again with the timed-message watcher
 * (installed before the page's scripts by `Prober.install` when `at.timedMessageMs` is above 0),
 * does nothing, waits while a page timer is due within `timedMessageMs` of the load event, and
 * judges what the page's timers showed and announced on their own (`judgeTimedMessages`). Pages
 * with no timer due cost one load and no wait. A page that navigates away on its own is skipped.
 */
export async function probeTimedMessages(
  d: ProbeDriver,
  config: Pick<AtConfig, 'timedMessageMs'>,
): Promise<Finding[]> {
  if (config.timedMessageMs === 0) return [];
  try {
    await d.fresh();
  } catch {
    return [];
  }
  const report = await d.page
    .evaluate(async (maxMs) => {
      const w = window.__clearA11yTimed;
      if (!w) return null;
      await w.settle(maxMs);
      return w.report();
    }, config.timedMessageMs + SETTLE_MARGIN_MS)
    .catch(() => null);
  if (!report || d.navigatedSinceFresh()) return [];
  return judgeTimedMessages(d.ctx, report);
}
