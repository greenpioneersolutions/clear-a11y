import type { Finding } from '@clear-a11y/core';
import {
  isLoadingText,
  LOADING_TEXT,
  judgeTransientMessage,
  MAX_READING_MS,
  messageDisappearsTooQuicklyRule,
  MS_PER_WORD,
  NOTICE_MS,
  readingTimeMs,
  WORD_PATTERN,
} from '../rules/message-disappears-too-quickly.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import type { AtConfig } from './config.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';
import { keepSafeToProbe, UNSAFE_CONTROL_NAME } from './safe-controls.js';

/** A message the watcher saw appear after an action. */
export interface WatchedMessage {
  selector: string;
  text: string;
  /** ms after the action. */
  appearedAt: number;
  /** ms after the action; null while still shown. */
  goneAt: number | null;
  isPopup: boolean;
  hasFocusable: boolean;
  progressLike: boolean;
  inCarousel: boolean;
  inLiveRegion: boolean;
  stillShownElsewhere: boolean;
  /** Removed while a new element with text appeared in the same place (a re-render, not a hide). */
  replaced: boolean;
  /** Inside the control passed to `mark` (its own label changed, "Copy" to "Copied"). */
  insideTrigger: boolean;
  /**
   * Removed while other text in the same section, card, form or dialog changed: the action moved
   * the view on (the next question or step), which the user started, not a timer.
   */
  viewChanged: boolean;
}

export interface TransientWatcher {
  /**
   * Starts watching: what is visible with text now is the baseline. `trigger` is the control
   * acted on, when known: text inside it is its own label, not a message.
   */
  mark(trigger?: Element | null): void;
  /**
   * True while a timeout started since `mark` (100 ms or more, not an interval) is due to fire
   * within `withinMs` from now: something the action started may still show a message.
   */
  due(withinMs: number): boolean;
  /**
   * Resolves once the DOM has been quiet for `quietMs` (at least `quietMs`, at most `maxAppearMs`
   * after `mark`), and then, while a timer started since `mark` is still pending or an animation
   * or transition is running, once every new message is gone or has stayed its reading time (at
   * most `maxMs`).
   */
  wait(o: {
    quietMs: number;
    maxAppearMs: number;
    maxMs: number;
    noticeMs: number;
    perWordMs: number;
    maxReadingMs: number;
    wordPattern: string;
    /** Text of loading indicators: not waited for (they are not messages). */
    loadingPattern: string;
  }): Promise<void>;
  /**
   * Stops watching and lists what appeared within `maxAppearMs` of `mark` (as given to `wait`, or
   * `appearLimitMs` here when `wait` was not used).
   */
  report(appearLimitMs?: number): WatchedMessage[];
}

declare global {
  interface Window {
    __clearA11yTransient?: TransientWatcher;
  }
}

/**
 * Runs in the page (`page.evaluate`, after load): self-contained, no imports, plain JSON results.
 * A MutationObserver on children, text and the attributes that show and hide things notices text
 * that becomes visible after `mark()`; the same observer and a 50 ms poll notice when it is
 * hidden, removed or emptied again. Timers (`setTimeout`, `setInterval` of 100 ms or more)
 * started after `mark()` are tracked until they fire or are cleared, and running CSS animations
 * and transitions are read from `document.getAnimations()`, so the probe waits for a message only
 * while something could still take it away. Text that changes around a message when it goes is
 * recorded too, to tell a view the user moved on from from a message hidden on a timer.
 */
export function installTransientWatcher(): void {
  if (window.__clearA11yTransient) return;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'HEAD']);
  const FOCUSABLE =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const POPUP =
    'dialog, [role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox], [role=tooltip], [role=tree], [role=grid], [popover]';
  const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
  const PROGRESS =
    '[role="progressbar"], progress, [aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i], [id*="spinner" i], [id*="loader" i], [id*="loading" i]';
  const CAROUSEL =
    '[aria-roledescription~="carousel" i], [aria-roledescription~="slide" i], [class*="carousel" i], [class*="slideshow" i], [class*="slider" i], [class*="swiper" i], [class*="marquee" i], [class*="ticker" i], marquee';
  /** The part of the view a message belongs to: when other text in it changes as the message goes, the view moved on. */
  const VIEW =
    'section, article, form, fieldset, dialog, main, [role=main], [role=region], [role=dialog], [role=alertdialog], [role=tabpanel], [role=group], [role=form]';
  const MAX_ELEMENTS = 4000;
  const MAX_CHANGES = 2000;
  /** A text change this close to a message going (ms) went with it. */
  const TOGETHER_MS = 150;
  /** Nothing has been able to hide a message for this long (ms): stop waiting. */
  const IDLE_MS = 150;

  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const visible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    const he = el as HTMLElement & { checkVisibility?: (o: Record<string, boolean>) => boolean };
    if (he.checkVisibility && !he.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const shown = (el: Element) => visible(el) && text(el) !== '';

  type Entry = {
    el: Element;
    /** Ancestors when it appeared: a container and its child that appear together are one message. */
    ancestors: Set<Element>;
    parent: Element | null;
    /** Nearest section, card, form or dialog around it when it appeared (`VIEW`). */
    view: Element | null;
    text: string;
    appearedAt: number;
    goneAt: number | null;
  };
  const state = {
    armed: false,
    markAt: 0,
    lastMutation: 0,
    /** Timers started since `mark()`: id to when they fire (Infinity for an interval). */
    pending: new Map<unknown, number>(),
    /** Elements whose text changed (text edited, or an element with text added) since `mark()`. */
    changes: [] as Array<{ el: Element; at: number }>,
    /** Shown with text at `mark()`. */
    baseline: new WeakSet<Element>(),
    /** In the document at `mark()`, and whether its visibility was read (the first 4000). */
    existing: new WeakSet<Element>(),
    checked: new WeakSet<Element>(),
    /** Only what appears this soon after `mark()` (ms) is credited to the action. */
    appearLimit: 1_500,
    entries: [] as Entry[],
    tracked: new WeakSet<Element>(),
    trigger: null as Element | null,
    poll: 0,
  };

  const origTimeout = window.setTimeout;
  const origInterval = window.setInterval;
  const origClearTimeout = window.clearTimeout;
  const origClearInterval = window.clearInterval;
  // Timer ids are numbers in the page; typed `unknown` because Node's timer types are in scope.
  const track = (id: unknown, delay: unknown, repeats: boolean) => {
    if (state.armed && typeof delay === 'number' && delay >= 100)
      state.pending.set(id, repeats ? Infinity : performance.now() + delay);
  };
  window.setTimeout = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    const id = origTimeout.apply(this, args);
    track(id, args[1], false);
    return id;
  } as typeof setTimeout;
  window.setInterval = function (this: unknown, ...args: Parameters<typeof setInterval>) {
    const id = origInterval.apply(this, args);
    track(id, args[1], true);
    return id;
  } as typeof setInterval;
  window.clearTimeout = function (this: unknown, id?: number) {
    if (id !== undefined) state.pending.delete(id);
    return origClearTimeout.call(this, id);
  } as typeof clearTimeout;
  window.clearInterval = function (this: unknown, id?: number) {
    if (id !== undefined) state.pending.delete(id);
    return origClearInterval.call(this, id);
  } as typeof clearInterval;
  /** Can anything still hide a message: a timer not yet fired, or a finite animation running? */
  const busy = (now: number): boolean => {
    // A timer's callback runs just after its time: allow 50 ms for it.
    for (const at of state.pending.values()) if (at + 50 > now) return true;
    const animations = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
    return animations.some(
      (a) =>
        a.playState === 'running' &&
        Number.isFinite(Number(a.effect?.getComputedTiming().endTime ?? Infinity)),
    );
  };
  const changed = (el: Element | null, now: number) => {
    if (el && state.changes.length < MAX_CHANGES) state.changes.push({ el, at: now });
  };

  const checkGone = (now: number) => {
    for (const e of state.entries) {
      if (e.goneAt === null && !shown(e.el)) e.goneAt = now;
    }
  };
  const consider = (el: Element | null, now: number) => {
    if (!el || SKIP.has(el.tagName) || state.tracked.has(el) || state.baseline.has(el)) return;
    // Past the read cap, an element that was already there is assumed to have been shown.
    if (state.existing.has(el) && !state.checked.has(el)) return;
    if (!document.body?.contains(el) || !shown(el)) return;
    state.tracked.add(el);
    const ancestors = new Set<Element>();
    for (let p = el.parentElement; p; p = p.parentElement) ancestors.add(p);
    state.entries.push({
      el,
      ancestors,
      parent: el.parentElement,
      view: el.parentElement?.closest(VIEW) ?? null,
      text: text(el),
      appearedAt: now,
      goneAt: null,
    });
  };

  const observer = new MutationObserver((records) => {
    if (!state.armed) return;
    const now = performance.now();
    state.lastMutation = now;
    for (const r of records) {
      if (r.type === 'characterData') {
        consider(r.target.parentElement, now);
        changed(r.target.parentElement, now);
      } else if (r.type === 'attributes') consider(r.target as Element, now);
      else {
        consider(r.target as Element, now);
        for (const n of Array.from(r.addedNodes)) {
          if (n.nodeType === Node.ELEMENT_NODE) consider(n as Element, now);
          if ((n.textContent ?? '').trim())
            changed(n.nodeType === Node.ELEMENT_NODE ? (n as Element) : (r.target as Element), now);
        }
      }
    }
    checkGone(now);
  });

  window.__clearA11yTransient = {
    mark(trigger) {
      state.trigger = trigger ?? null;
      state.baseline = new WeakSet();
      state.existing = new WeakSet();
      state.checked = new WeakSet();
      const els = Array.from(document.body ? document.body.getElementsByTagName('*') : []);
      els.forEach((el, i) => {
        state.existing.add(el);
        if (i >= MAX_ELEMENTS || SKIP.has(el.tagName)) return;
        state.checked.add(el);
        if (shown(el)) state.baseline.add(el);
      });
      state.entries = [];
      state.tracked = new WeakSet();
      state.pending = new Map<unknown, number>();
      state.changes = [];
      state.markAt = performance.now();
      state.lastMutation = state.markAt;
      state.armed = true;
      observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open'],
      });
      clearInterval(state.poll);
      state.poll = origInterval(() => checkGone(performance.now()), 50);
    },
    due(withinMs) {
      const now = performance.now();
      for (const at of state.pending.values())
        if (Number.isFinite(at) && at + 50 > now && at <= now + withinMs) return true;
      return false;
    },
    wait(o) {
      state.appearLimit = o.maxAppearMs;
      const words = new RegExp(o.wordPattern, 'gu');
      const loading = new RegExp(o.loadingPattern, 'i');
      const readingMs = (t: string) =>
        Math.min(o.maxReadingMs, o.noticeMs + (t.match(words) ?? []).length * o.perWordMs);
      let idleSince: number | null = null;
      return new Promise<void>((resolve) => {
        const tick = () => {
          const now = performance.now();
          const since = now - state.markAt;
          if (since >= o.maxMs) return resolve();
          const appearing =
            since < o.quietMs || (since < o.maxAppearMs && now - state.lastMutation < o.quietMs);
          if (appearing) return void origTimeout(tick, 25);
          checkGone(now);
          // Nothing can take a message away without a pending timer, an animation or a
          // transition. Stop once none has been there for a moment (a transition's end event may
          // still start a timer).
          if (busy(now)) idleSince = null;
          else idleSince ??= now;
          const waiting =
            (idleSince === null || now - idleSince < IDLE_MS) &&
            state.entries.some(
              (e) =>
                e.goneAt === null &&
                e.appearedAt - state.markAt <= state.appearLimit &&
                !loading.test(e.text) &&
                !e.el.closest(PROGRESS) &&
                now - e.appearedAt < readingMs(e.text),
            );
          if (!waiting) return resolve();
          origTimeout(tick, 50);
        };
        tick();
      });
    },
    report(appearLimitMs) {
      if (appearLimitMs !== undefined) state.appearLimit = appearLimitMs;
      const now = performance.now();
      checkGone(now);
      state.armed = false;
      observer.disconnect();
      clearInterval(state.poll);
      const bodyText = (document.body?.innerText ?? '').replace(/\s+/g, ' ');
      // Later appearances come from timers, not from the action (a "just bought" pop-up, a
      // rotator); they are kept only to recognize re-renders.
      const all = state.entries.filter((e) => e.appearedAt - state.markAt <= state.appearLimit);
      // Topmost only: a container and its child that appeared together are one message.
      const top = all.filter(
        (e) => !all.some((o) => o !== e && (e.ancestors.has(o.el) || o.el.contains(e.el))),
      );
      const replaced = (e: Entry) => {
        const gone = e.goneAt;
        if (gone === null) return false;
        return state.entries.some(
          (o) =>
            o !== e &&
            o.goneAt === null &&
            o.parent === e.parent &&
            Math.abs(o.appearedAt - gone) <= 150,
        );
      };
      // Other text in its section, card, form or dialog changed as it went: the view the user
      // acted on moved on (the next question or step), so the user removed it, not a timer.
      const viewChanged = (e: Entry) => {
        const gone = e.goneAt;
        const view = e.view;
        if (gone === null || !view) return false;
        return state.changes.some(
          (c) =>
            Math.abs(c.at - gone) <= TOGETHER_MS &&
            c.el !== e.el &&
            !e.ancestors.has(c.el) &&
            !e.el.contains(c.el) &&
            view.contains(c.el),
        );
      };
      return top.map((e) => {
        const el = e.el;
        const selector =
          el.isConnected && window.__clearA11y ? window.__clearA11y.selector(el) : '';
        return {
          selector,
          text: e.text,
          appearedAt: Math.round(e.appearedAt - state.markAt),
          goneAt: e.goneAt === null ? null : Math.round(e.goneAt - state.markAt),
          isPopup: !!el.closest(POPUP) || !!el.querySelector(POPUP),
          hasFocusable: el.matches(FOCUSABLE) || !!el.querySelector(FOCUSABLE),
          progressLike: !!el.closest(PROGRESS) || !!el.querySelector(PROGRESS),
          inCarousel: !!el.closest(CAROUSEL),
          inLiveRegion: !!el.closest(LIVE) || !!el.querySelector(LIVE),
          stillShownElsewhere: e.goneAt !== null && bodyText.includes(e.text),
          replaced: replaced(e),
          insideTrigger:
            !!state.trigger && (e.el === state.trigger || e.ancestors.has(state.trigger)),
          viewChanged: viewChanged(e),
        };
      });
    },
  };
}

/** A control the probe acts on. */
interface Target {
  selector: string;
  kind: 'field' | 'button';
  name: string;
  /** Buttons: every string the in-page pattern tested (aria-label, text, value), uncut. */
  tested?: string[];
}

/**
 * Runs in the page: fields with a focus handler (on the field, an ancestor or the document) and
 * plain buttons with a click handler, the controls that can show a message. Requires the
 * listener spy (installed before the page's scripts) and the page helpers.
 */
function listTargets(max: { fields: number; buttons: number; unsafe: string }): Target[] {
  const h = window.__clearA11y!;
  const spy = window.__clearA11yListeners;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const handled = (el: Element, check: (t: EventTarget) => boolean) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (check(n)) return true;
    return check(document) || check(window);
  };
  const focusHandled = (el: Element) => handled(el, (t) => spy?.hasFocusListener(t) ?? false);
  const clickHandled = (el: Element) =>
    handled(el, (t) => (spy?.types(t) ?? []).some((x) => /^(click|pointerup|mouseup)$/.test(x)));
  const FIELD =
    'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea';
  const fields = Array.from(document.querySelectorAll(FIELD))
    .filter((el) => h.isVisible(el) && !(el as HTMLInputElement).disabled && focusHandled(el))
    .slice(0, max.fields)
    .map((el) => ({
      selector: h.selector(el),
      kind: 'field' as const,
      name: clean(
        Array.from((el as HTMLInputElement).labels ?? [])
          .map((l) => l.textContent)
          .join(' ') || el.getAttribute('aria-label'),
      ).slice(0, 80),
    }));
  // Never press what may delete, buy or send something on a signed-in site (`isSafeToProbe`).
  const DESTRUCTIVE = new RegExp(max.unsafe, 'i');
  const COMPOSITE =
    'dialog, [role=dialog], [role=alertdialog], [role=menu], [role=menubar], [role=listbox], [role=tablist], [role=tree], [role=grid], [role=combobox]';
  const buttons = Array.from(document.querySelectorAll('button, [role=button], input[type=button]'))
    .filter((el) => {
      const role = el.getAttribute('role');
      if (role && role !== 'button') return false;
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
        return false;
      if (el instanceof HTMLButtonElement && el.type !== 'button' && el.form) return false;
      // Disclosures and popup buttons show sections, not messages.
      if ((el.getAttribute('aria-haspopup') ?? 'false') !== 'false') return false;
      if (el.hasAttribute('aria-expanded') || el.hasAttribute('aria-controls')) return false;
      if (el.closest(COMPOSITE)) return false;
      const name = `${el.getAttribute('aria-label') ?? ''} ${(el as HTMLElement).innerText ?? ''} ${(el as HTMLInputElement).value ?? ''}`;
      if (DESTRUCTIVE.test(name)) return false;
      return h.isVisible(el) && clickHandled(el);
    })
    .slice(0, max.buttons)
    .map((el) => ({
      selector: h.selector(el),
      kind: 'button' as const,
      name: clean(el.getAttribute('aria-label') ?? (el as HTMLElement).innerText).slice(0, 80),
      tested: [
        el.getAttribute('aria-label') ?? '',
        (el as HTMLElement).innerText ?? '',
        (el as HTMLInputElement).value ?? '',
      ],
    }));
  return [...fields, ...buttons];
}

/** Longest a message is watched after an action (reading time cap plus time to appear). */
const MAX_WATCH_MS = MAX_READING_MS + 1_500;

/**
 * Transient message probe (default state, SC 2.2.1): on a fresh load (only when the page has such
 * controls), focus each field that has
 * a focus handler and press each plain button that has a click handler, and watch for text that
 * appears and then disappears on its own before it could be read (`readingTimeMs`). The probe
 * has its own time budget (`at.transientBudgetMs`); when it runs out with controls left, the
 * rule's findings on this page view are reported as cut short (ADR 0026).
 */
export async function probeTransientMessages(
  d: ProbeDriver,
  config: Pick<AtConfig, 'transientMessages' | 'transientBudgetMs' | 'settleMs' | 'maxSettleMs'>,
): Promise<Finding[]> {
  if (config.transientMessages === 0) return [];
  const deadline = Date.now() + config.transientBudgetMs;
  const findings: Finding[] = [];
  const max = {
    fields: config.transientMessages,
    buttons: config.transientMessages,
    unsafe: UNSAFE_CONTROL_NAME.source,
  };
  // Most pages have no control with a focus or click handler: look on the page as the earlier
  // probes left it (the listener spy is already there) and reload only when there is work.
  const any = await d.page.evaluate(listTargets, max).catch(() => [] as Target[]);
  if (!any.length) return [];
  await d.fresh();
  await d.page.evaluate(installTransientWatcher);
  // Buttons read again in Node with every string the page tested, uncut: the in-page pattern
  // misses zero-width and full-width names. Fields are only focused, never changed.
  // #232: nothing in a CAPTCHA, or in a form that holds one, is focused or pressed.
  const targets = await keepAwayFromCaptcha(
    d.page,
    keepSafeToProbe(await d.page.evaluate(listTargets, max), (t) =>
      t.kind === 'button' ? [t.name, ...(t.tested ?? [])] : [],
    ),
    (t) => t.selector,
  );
  const reported = new Set<string>();
  const cut = () =>
    d.ctx.reportIncomplete?.('time-budget', { ruleId: messageDisappearsTooQuicklyRule.id });
  let dirty = false;
  for (const target of targets) {
    if (d.outOfTime()) break;
    if (Date.now() > deadline) {
      cut();
      break;
    }
    // Start each control from a clean page when the last one left something on screen or
    // navigated: an open overlay could take the next click.
    if (dirty || d.navigatedSinceFresh()) {
      await d.fresh();
      await d.page.evaluate(installTransientWatcher);
      dirty = false;
    }
    const found = await d.page.evaluate(
      ({ selector, kind }) => {
        const el = document.querySelector(selector) as HTMLElement | null;
        if (!el) return false;
        window.__clearA11yTransient!.mark();
        if (kind === 'field') el.focus();
        return true;
      },
      { selector: target.selector, kind: target.kind },
    );
    if (!found) continue;
    if (target.kind === 'button') {
      try {
        await d.page
          .locator(target.selector)
          .first()
          .click({ force: true, timeout: 2_000, noWaitAfter: true });
      } catch {
        await d.page
          .evaluate(
            (sel) => (document.querySelector(sel) as HTMLElement | null)?.click(),
            target.selector,
          )
          .catch(() => undefined);
      }
    }
    if (d.navigatedSinceFresh()) continue;
    // A watch never runs past the probe's budget.
    const watchMs = Math.min(MAX_WATCH_MS, Math.max(500, deadline - Date.now()));
    const started = Date.now();
    const messages = await d.page
      .evaluate(
        async (o) => {
          await window.__clearA11yTransient!.wait(o);
          return window.__clearA11yTransient!.report();
        },
        {
          quietMs: config.settleMs,
          maxAppearMs: config.maxSettleMs,
          maxMs: watchMs,
          noticeMs: NOTICE_MS,
          perWordMs: MS_PER_WORD,
          maxReadingMs: MAX_READING_MS,
          wordPattern: WORD_PATTERN.source,
          loadingPattern: LOADING_TEXT.source,
        },
      )
      .catch(() => [] as WatchedMessage[]);
    if (watchMs < MAX_WATCH_MS && Date.now() - started >= watchMs) cut();
    dirty = messages.length > 0;
    for (const m of messages) {
      if (m.goneAt === null || m.replaced) continue;
      const visibleMs = m.goneAt - m.appearedAt;
      const tier = judgeTransientMessage({
        ...m,
        visibleMs,
        progressLike: m.progressLike || isLoadingText(m.text),
      });
      // One finding per message text on a page: several controls may show the same message.
      const key = m.text;
      if (!tier || reported.has(key)) continue;
      reported.add(key);
      const action =
        target.kind === 'field'
          ? `Focusing ${target.name ? `the ${quote(target.name)} field` : target.selector}`
          : `Pressing ${target.name ? quote(target.name) : target.selector}`;
      const seconds = (visibleMs / 1000).toFixed(1);
      const needed = (readingTimeMs(m.text) / 1000).toFixed(1);
      findings.push(
        atFinding(d.ctx, messageDisappearsTooQuicklyRule, {
          // A removed message has no selector any more: point at the control that showed it.
          selector: m.selector || target.selector,
          tier,
          confidence: tier === 'likely' ? 0.75 : 0.5,
          message: `${action} shows ${quote(m.text)}, which disappears on its own after ${seconds} s, before it can be read (about ${needed} s for this message), and nothing on the page keeps it there. People who read slowly or use magnification miss it.`,
          ...(tier === 'needs-review'
            ? {
                question:
                  'Can users keep this message on screen (it stays while focused or hovered, or there is a setting), or find the same information somewhere it stays?',
              }
            : {}),
          evidence: {
            ...(m.inLiveRegion ? { announcement: m.text } : {}),
            data: {
              trigger: target.selector,
              action: target.kind === 'field' ? 'focus' : 'press',
              text: m.text,
              visibleMs,
              readingTimeMs: readingTimeMs(m.text),
              inLiveRegion: m.inLiveRegion,
              removed: !m.selector,
            },
          },
        }),
      );
    }
  }
  return findings;
}
