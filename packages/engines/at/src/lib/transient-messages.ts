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
import type { AtConfig } from './config.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';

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
}

export interface TransientWatcher {
  /** Starts watching: what is visible with text now is the baseline. */
  mark(): void;
  /**
   * Resolves once the DOM has been quiet for `quietMs` (at least `quietMs`, at most `maxAppearMs`
   * after `mark`), and then, if a timer, animation or transition was started since `mark`, once
   * every new message is gone or has stayed its reading time (at most `maxMs`).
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
  /** Stops watching and lists what appeared within `maxAppearMs` of `mark`. */
  report(): WatchedMessage[];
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
 * hidden, removed or emptied again. Timers (`setTimeout`, `setInterval` of 100 ms or more) and
 * CSS animations or transitions started after `mark()` are counted, so the probe only waits for a
 * message when something could still take it away.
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
  const MAX_ELEMENTS = 4000;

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
    text: string;
    appearedAt: number;
    goneAt: number | null;
  };
  const state = {
    armed: false,
    markAt: 0,
    lastMutation: 0,
    timers: 0,
    /** Shown with text at `mark()`. */
    baseline: new WeakSet<Element>(),
    /** In the document at `mark()`, and whether its visibility was read (the first 4000). */
    existing: new WeakSet<Element>(),
    checked: new WeakSet<Element>(),
    /** Only what appears this soon after `mark()` (ms) is credited to the action. */
    appearLimit: 1_500,
    entries: [] as Entry[],
    tracked: new WeakSet<Element>(),
    poll: 0,
  };

  const origTimeout = window.setTimeout;
  const origInterval = window.setInterval;
  const count = (delay: unknown) => {
    if (state.armed && typeof delay === 'number' && delay >= 100) state.timers++;
  };
  window.setTimeout = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    count(args[1]);
    return origTimeout.apply(this, args);
  } as typeof setTimeout;
  window.setInterval = function (this: unknown, ...args: Parameters<typeof setInterval>) {
    count(args[1]);
    return origInterval.apply(this, args);
  } as typeof setInterval;
  for (const type of ['animationstart', 'transitionrun'])
    document.addEventListener(
      type,
      () => {
        if (state.armed) state.timers++;
      },
      true,
    );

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
      if (r.type === 'characterData') consider(r.target.parentElement, now);
      else if (r.type === 'attributes') consider(r.target as Element, now);
      else {
        consider(r.target as Element, now);
        for (const n of Array.from(r.addedNodes))
          if (n.nodeType === Node.ELEMENT_NODE) consider(n as Element, now);
      }
    }
    checkGone(now);
  });

  window.__clearA11yTransient = {
    mark() {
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
      state.timers = 0;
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
    wait(o) {
      state.appearLimit = o.maxAppearMs;
      const words = new RegExp(o.wordPattern, 'gu');
      const loading = new RegExp(o.loadingPattern, 'i');
      const readingMs = (t: string) =>
        Math.min(o.maxReadingMs, o.noticeMs + (t.match(words) ?? []).length * o.perWordMs);
      return new Promise<void>((resolve) => {
        const tick = () => {
          const now = performance.now();
          const since = now - state.markAt;
          if (since >= o.maxMs) return resolve();
          const appearing =
            since < o.quietMs || (since < o.maxAppearMs && now - state.lastMutation < o.quietMs);
          if (appearing) return void origTimeout(tick, 25);
          checkGone(now);
          // Nothing can take a message away without a timer, an animation or a transition.
          const waiting =
            state.timers > 0 &&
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
    report() {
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
}

/**
 * Runs in the page: fields with a focus handler (on the field, an ancestor or the document) and
 * plain buttons with a click handler, the controls that can show a message. Requires the
 * listener spy (installed before the page's scripts) and the page helpers.
 */
function listTargets(max: { fields: number; buttons: number }): Target[] {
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
  // Never press what may delete, buy or send something on a signed-in site.
  const DESTRUCTIVE =
    /\b(delete|remove|discard|clear|cancel|unsubscribe|sign ?out|log ?out|pay|buy|purchase|order|checkout|send|submit|reset|close account)\b/i;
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
  const max = { fields: config.transientMessages, buttons: config.transientMessages };
  // Most pages have no control with a focus or click handler: look on the page as the earlier
  // probes left it (the listener spy is already there) and reload only when there is work.
  const any = await d.page.evaluate(listTargets, max).catch(() => [] as Target[]);
  if (!any.length) return [];
  await d.fresh();
  await d.page.evaluate(installTransientWatcher);
  const targets = await d.page.evaluate(listTargets, max);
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
