import { ensureHelpers, gotoAndSettle, type Page, type PageHelpers } from '@clear-a11y/browser';
import {
  MAX_FALLBACK_TRIALS,
  motionVerdict,
  motionWithoutPauseRule,
  PAGE_PAUSE_CONTROL_NAME,
  PAUSE_CONTROL_NAME,
  pickMoving,
  pickRevealedAction,
  planFallbackTrials,
  updateRateLowered,
  type FallbackControl,
  type MotionEntry,
  type PauseControlState,
} from '../rules/motion-without-pause.js';
import type { VisualRun } from './context.js';

/** One observation of the page: everything that moved, and how long we watched. */
export interface MotionSample {
  entries: MotionEntry[];
  observeMs: number;
}

/**
 * Watches the page for motion. Self-contained (runs in the page through `page.evaluate`).
 *
 * - CSS animations and Web Animations: `document.getAnimations()`, running ones only.
 * - Script-driven motion (timers, requestAnimationFrame, auto-updating text): a MutationObserver
 *   records when `style`, `class`, `hidden`, `src`, text and children change. Changes inside a
 *   carousel-like container count for that container; others count for the element and its
 *   three nearest ancestors, so a ticker's text node rolls up to a box worth reporting.
 *
 * The window is `shortMs`, or `longMs` when a carousel, slider, slideshow, ticker or marquee is
 * on the page without a running animation to explain it (rotations every few seconds need the
 * longer look).
 */
export async function sampleMotion(args: {
  shortMs: number;
  longMs: number;
  maxEntries: number;
}): Promise<MotionSample> {
  const h = window.__clearA11y as PageHelpers;
  const HINT =
    '[aria-roledescription~="carousel" i], [aria-roledescription~="slide" i], [class*="carousel" i], [class*="slideshow" i], [class*="slider" i], [class*="swiper" i], [class*="splide" i], [class*="glide" i], [class*="slick" i], [class*="marquee" i], [class*="ticker" i], [id*="carousel" i], [id*="slideshow" i], [id*="slider" i], [id*="ticker" i], marquee';
  const PROGRESS =
    '[role="progressbar"], progress, [aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i], [id*="spinner" i], [id*="loader" i], [id*="loading" i]';
  const visible = (el: Element): boolean => {
    if (
      typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const longAnimation = (a: Animation): boolean => {
    if (a.playState !== 'running') return false;
    const t = a.effect?.getComputedTiming();
    const d = t?.activeDuration;
    return typeof d === 'number' ? !Number.isFinite(d) || d > 5000 : false;
  };
  const hints = Array.from(document.querySelectorAll(HINT)).filter(visible);
  const animatedAtStart = document
    .getAnimations()
    .filter(longAnimation)
    .map((a) => (a.effect as KeyframeEffect | null)?.target)
    .filter((t): t is Element => !!t);
  const unexplained = hints.some(
    (hint) => !animatedAtStart.some((t) => hint === t || hint.contains(t) || t.contains(hint)),
  );
  const observeMs = unexplained ? args.longMs : args.shortMs;

  const times = new Map<Element, number[]>();
  const add = (el: Element, t: number) => {
    const list = times.get(el);
    if (list) list.push(t);
    else times.set(el, [t]);
  };
  const observer = new MutationObserver((records) => {
    const now = performance.now();
    for (const r of records) {
      const el = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      if (!el || !document.body.contains(el)) continue;
      const carousel = el.closest(HINT);
      if (carousel) {
        add(carousel, now);
        continue;
      }
      let n: Element | null = el;
      for (let d = 0; n && n !== document.body && d < 4; d++, n = n.parentElement) add(n, now);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'src', 'srcset', 'transform'],
  });
  await new Promise((resolve) => setTimeout(resolve, observeMs));
  observer.disconnect();

  const bodyText = (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().length;
  const textLen = (el: Element) =>
    ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().length;
  const base = (el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      selector: h.selector(el),
      inCarousel: !!el.closest(HINT),
      width: Math.round(r.width),
      height: Math.round(r.height),
      progressLike: !!el.closest(PROGRESS),
      otherText: Math.max(0, bodyText - textLen(el)),
    };
  };

  const entries: (MotionEntry & { el: Element })[] = [];
  const animated = new Map<Element, { infinite: boolean; activeMs: number }>();
  for (const a of document.getAnimations()) {
    if (!longAnimation(a)) continue;
    const target = (a.effect as KeyframeEffect | null)?.target;
    if (!target || !visible(target)) continue;
    const d = a.effect?.getComputedTiming().activeDuration as number;
    const prev = animated.get(target);
    const infinite = !Number.isFinite(d) || !!prev?.infinite;
    animated.set(target, {
      infinite,
      activeMs: Math.max(prev?.activeMs ?? 0, Number.isFinite(d) ? d : 0),
    });
  }
  for (const [el, a] of animated) {
    entries.push({
      el,
      id: entries.length,
      ancestors: [],
      source: 'animation',
      infinite: a.infinite,
      activeMs: a.infinite ? null : Math.round(a.activeMs),
      bursts: 0,
      mutations: 0,
      spanMs: 0,
      ...base(el),
    });
  }
  const busiest = Array.from(times.entries())
    .filter(([el]) => el.isConnected && visible(el))
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, args.maxEntries);
  for (const [el, ts] of busiest) {
    ts.sort((a, b) => a - b);
    let bursts = 0;
    let last = -Infinity;
    for (const t of ts) {
      if (t - last > 250) bursts++;
      last = t;
    }
    entries.push({
      el,
      id: entries.length,
      ancestors: [],
      source: 'mutation',
      infinite: false,
      activeMs: null,
      bursts,
      mutations: ts.length,
      spanMs: Math.round((ts[ts.length - 1] ?? 0) - (ts[0] ?? 0)),
      ...base(el),
    });
  }
  for (const a of entries) {
    for (const b of entries) {
      if (a !== b && a.el !== b.el && a.el.contains(b.el)) b.ancestors.push(a.id);
    }
  }
  return { entries: entries.map(({ el: _el, ...rest }) => rest), observeMs };
}

/**
 * For each selector: the first visible control near it that may pause, stop or hide it (named
 * like `pattern`), else one anywhere on the page named like `pagePattern` (W3C ACT efbfc7 puts
 * "Pause changes" next to the paragraph, outside the containers searched). Buttons, switches,
 * checkboxes and `<input type="button|submit|reset">` named by their `value`; submit buttons
 * inside a form are left alone, so a scan never submits one.
 */
export function pauseControlCandidates(args: {
  selectors: string[];
  pattern: string;
  pagePattern: string;
}): {
  selector: string;
  control: string | null;
  name: string;
}[] {
  const h = window.__clearA11y as PageHelpers;
  const pattern = new RegExp(args.pattern, 'i');
  const GLOBAL = new RegExp(args.pagePattern, 'i');
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (el: Element): string => {
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    if (el instanceof HTMLInputElement) {
      const labels = clean(Array.from(el.labels ?? [], (l) => l.textContent).join(' '));
      return labels || clean(el.value) || clean(el.title);
    }
    return (
      clean((el as HTMLElement).innerText ?? el.textContent) || clean(el.getAttribute('title'))
    );
  };
  const controls = Array.from(
    document.querySelectorAll(
      'button, [role="button"], [role="switch"], input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], [aria-pressed]',
    ),
  ).filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    if (
      (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) &&
      el.type === 'submit' &&
      el.form
    )
      return false;
    const r = el.getBoundingClientRect();
    return h.isVisible(el) && r.width > 0 && r.height > 0;
  });
  return args.selectors.map((selector) => {
    const target = document.querySelector(selector);
    if (!target) return { selector, control: null, name: '' };
    // The closest container (up to four levels up) holding a matching control: carousels and
    // tickers keep their controls next to the moving content.
    let near: Element | undefined;
    let scope: Element | null = target;
    for (let i = 0; !near && scope && scope !== document.body && i <= 4; i++) {
      const box: Element = scope;
      near = controls.find((c) => box.contains(c) && pattern.test(nameOf(c)));
      scope = scope.parentElement;
    }
    // Else a page-wide one: the one sharing the deepest container with the content, so each of
    // two moving things on a page gets its own control.
    let global = near;
    if (!global) {
      const lineage = new Map<Element, number>();
      for (let n: Element | null = target, d = 0; n; n = n.parentElement, d++) lineage.set(n, d);
      const distance = (c: Element): number => {
        for (let n: Element | null = c; n; n = n.parentElement) {
          const d = lineage.get(n);
          if (d !== undefined) return d;
        }
        return Infinity;
      };
      let best = Infinity;
      for (const c of controls) {
        const name = nameOf(c);
        if (name.length > 200 || !GLOBAL.test(name)) continue;
        const d = distance(c);
        if (d < best) {
          best = d;
          global = c;
        }
      }
    }
    return {
      selector,
      control: global ? h.selector(global) : null,
      name: global ? nameOf(global) : '',
    };
  });
}

/** True when the two selectors name the same element or one contains the other. */
export function relatedTargets(args: { a: string; others: string[] }): boolean {
  const x = document.querySelector(args.a);
  if (!x) return false;
  return args.others.some((s) => {
    const y = document.querySelector(s);
    return !!y && (x === y || x.contains(y) || y.contains(x));
  });
}

/** True when no long-running animation is left on the element or inside it. */
export function animationsStopped(selector: string): boolean {
  const el = document.querySelector(selector);
  if (!el) return true;
  return !el.getAnimations({ subtree: true }).some((a) => {
    if (a.playState !== 'running') return false;
    const d = a.effect?.getComputedTiming().activeDuration;
    return typeof d === 'number' && (!Number.isFinite(d) || d > 5000);
  });
}

/** True when the element is no longer rendered (the "hide" mechanism). */
export function isGone(selector: string): boolean {
  const el = document.querySelector(selector);
  if (!el || !el.isConnected) return true;
  const r = el.getBoundingClientRect();
  return (
    r.width === 0 ||
    r.height === 0 ||
    (typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
  );
}

/**
 * The controls on the page that may lead to a pause or frequency setting, for the fallback
 * trials: buttons, switches, checkboxes, disclosures (`aria-expanded`, `aria-haspopup`,
 * `<summary>`), and text, number, range and select fields with the buttons next to them.
 * Visible, enabled ones only. Never a submit button inside a form, and never a link to another
 * page. `remember` keeps the set seen now; `onlyNew` then lists only controls that appeared
 * since (what an opener revealed). `distance`: levels from the closest of `selectors` up to the
 * container it shares with the control.
 */
export function listFallbackControls(args: {
  selectors: string[];
  remember: boolean;
  onlyNew: boolean;
}): FallbackControl[] {
  const h = window.__clearA11y as PageHelpers;
  const store = window as unknown as { __clearA11yMotionSeen?: WeakSet<Element> };
  // Names are capped just past what the pure checks read, so a paragraph-sized name is refused.
  const clean = (s: string | null | undefined) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 201);
  const nameOf = (el: Element): string => {
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      const labels = clean(Array.from(el.labels ?? [], (l) => l.textContent).join(' '));
      if (labels) return labels;
      if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type))
        return clean(el.value) || clean(el.title);
      return clean(el.getAttribute('placeholder')) || clean(el.title);
    }
    return (
      clean((el as HTMLElement).innerText ?? el.textContent) || clean(el.getAttribute('title'))
    );
  };
  const shown = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    return h.isVisible(el) && r.width > 0 && r.height > 0;
  };
  const safe = (el: Element): boolean => {
    if ((el as HTMLButtonElement).disabled) return false;
    if (
      (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) &&
      el.type === 'submit' &&
      el.form
    )
      return false;
    const link = el.closest('a[href]');
    return !link || (link.getAttribute('href') ?? '').startsWith('#');
  };
  const buttons = Array.from(
    document.querySelectorAll(
      'button, [role="button"], [role="switch"], input[type="button"], input[type="submit"], input[type="reset"], input[type="checkbox"], [aria-pressed], [aria-expanded], [aria-haspopup], summary',
    ),
  ).filter((el) => shown(el) && safe(el));
  const fields = Array.from(
    document.querySelectorAll(
      'select, input:not([type]), input[type="text"], input[type="number"], input[type="range"]',
    ),
  ).filter(
    (el) =>
      shown(el) &&
      !(el as HTMLInputElement).disabled &&
      !(el instanceof HTMLInputElement && el.readOnly),
  );
  const seen = args.onlyNew ? store.__clearA11yMotionSeen : undefined;
  if (args.remember) store.__clearA11yMotionSeen = new WeakSet([...buttons, ...fields]);
  const fresh = (el: Element) => !seen || !seen.has(el);

  const lineages = args.selectors.flatMap((s) => {
    const t = document.querySelector(s);
    if (!t) return [];
    const m = new Map<Element, number>();
    for (let n: Element | null = t, d = 0; n; n = n.parentElement, d++) m.set(n, d);
    return [m];
  });
  const FAR = 999;
  const distance = (c: Element): number => {
    let best = FAR;
    for (const lineage of lineages) {
      for (let n: Element | null = c; n; n = n.parentElement) {
        const d = lineage.get(n);
        if (d !== undefined) {
          best = Math.min(best, d);
          break;
        }
      }
    }
    return best;
  };
  const num = (v: string | null): number | null => {
    const x = v === null ? NaN : Number.parseFloat(v);
    return Number.isFinite(x) ? x : null;
  };

  const out: FallbackControl[] = [];
  for (const b of buttons) {
    if (!fresh(b)) continue;
    out.push({
      selector: h.selector(b),
      name: nameOf(b),
      kind: 'button',
      distance: distance(b),
      expands:
        b.hasAttribute('aria-expanded') ||
        b.hasAttribute('aria-controls') ||
        b.hasAttribute('aria-haspopup') ||
        b.tagName === 'SUMMARY',
    });
  }
  for (const f of fields) {
    if (!fresh(f)) continue;
    // Buttons sharing a container with the field, up to three levels up, closest first.
    const near: { selector: string; name: string; d: number }[] = [];
    const placed = new Set<Element>();
    for (let n = f.parentElement, d = 1; n && d <= 3; n = n.parentElement, d++) {
      for (const b of buttons) {
        if (placed.has(b) || !n.contains(b)) continue;
        placed.add(b);
        near.push({ selector: h.selector(b), name: nameOf(b), d });
      }
    }
    const select = f instanceof HTMLSelectElement ? f : null;
    const input = f instanceof HTMLInputElement ? f : null;
    out.push({
      selector: h.selector(f),
      name: nameOf(f),
      kind: 'field',
      fieldType: select
        ? 'select'
        : input?.type === 'number'
          ? 'number'
          : input?.type === 'range'
            ? 'range'
            : 'text',
      value: (f as HTMLInputElement | HTMLSelectElement).value.slice(0, 50),
      min: input ? num(input.getAttribute('min')) : null,
      max: input ? num(input.getAttribute('max')) : null,
      ...(select
        ? {
            options: Array.from(select.options)
              .slice(0, 50)
              .map((o) => ({ value: o.value, label: clean(o.label || o.text) })),
          }
        : {}),
      nearButtons: near
        .sort((a, b) => a.d - b.d)
        .slice(0, 5)
        .map(({ selector, name }) => ({ selector, name })),
      distance: distance(f),
      expands: false,
    });
  }
  return out.slice(0, 300);
}

/**
 * Sets a field's value the way typing or choosing would: through the prototype's `value` setter
 * (so frameworks that track the value see it), then `input` and `change` events.
 */
export function setFieldValue(args: { selector: string; value: string }): boolean {
  const el = document.querySelector(args.selector);
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : null;
  if (!el || !proto) return false;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, args.value);
  else (el as HTMLInputElement).value = args.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** For each of `others`: is it the same element as `a`, inside it, or around it? */
export function relatedMask(args: { a: string; others: string[] }): boolean[] {
  const x = document.querySelector(args.a);
  return args.others.map((s) => {
    const y = document.querySelector(s);
    return !!x && !!y && (x === y || x.contains(y) || y.contains(x));
  });
}

export interface MotionOptions {
  shortMs: number;
  longMs: number;
  maxEntries: number;
  timeoutMs: number;
}

/** Moving targets on `page` right now, as selectors of that document. */
async function movingNow(page: Page, opts: MotionOptions): Promise<string[]> {
  const sample = await page.evaluate(sampleMotion, {
    shortMs: opts.shortMs,
    longMs: opts.longMs,
    maxEntries: opts.maxEntries,
  });
  return pickMoving(sample.entries, sample.observeMs).map((e) => e.selector);
}

/** A control the fallback trials set or pressed. */
export interface TriedControl {
  kind: 'frequency' | 'opener';
  selector: string;
  name: string;
  /** For an opener: the control it revealed that was pressed or set. */
  revealed?: { selector: string; name: string };
  /** For a frequency field: the value tried. */
  value?: string;
}

const withoutHash = (url: string): string => url.split('#')[0] ?? url;

/** Sets a frequency field to `value` and presses its apply button, if it has one. */
async function applyFrequency(
  page: Page,
  t: { field: string; value: string; apply: string | null },
): Promise<void> {
  if (!(await page.evaluate(setFieldValue, { selector: t.field, value: t.value })))
    throw new Error(`frequency field not found: ${t.field}`);
  if (t.apply) await page.locator(t.apply).first().click({ timeout: 2_000 });
}

/**
 * Which of `entries` stopped, went away, or now update at most half as often (one new look for
 * all of them). `baselineMs` is how long the first look watched.
 */
async function settledEntries(
  page: Page,
  opts: MotionOptions,
  entries: readonly MotionEntry[],
  baselineMs: number,
): Promise<Set<string>> {
  const done = new Set<string>();
  const changing = entries.filter((e) => e.source === 'mutation');
  const after = changing.length
    ? await page.evaluate(sampleMotion, {
        shortMs: opts.shortMs,
        longMs: opts.longMs,
        maxEntries: opts.maxEntries,
      })
    : null;
  const still = after ? pickMoving(after.entries, after.observeMs) : [];
  for (const e of entries) {
    if (await page.evaluate(isGone, e.selector)) {
      done.add(e.selector);
    } else if (e.source === 'animation') {
      if (await page.evaluate(animationsStopped, e.selector)) done.add(e.selector);
    } else if (after) {
      const mask = await page.evaluate(relatedMask, {
        a: e.selector,
        others: still.map((s) => s.selector),
      });
      const related = still.filter((_, i) => mask[i]);
      const bursts = Math.max(0, ...related.map((r) => r.bursts));
      if (
        !related.length ||
        updateRateLowered(
          { bursts: e.bursts, observeMs: baselineMs },
          { bursts, observeMs: after.observeMs },
        )
      )
        done.add(e.selector);
    }
  }
  return done;
}

/**
 * The fallback for moving content no visible pause control stopped (W3C ACT efbfc7 passed
 * examples 4 and 5): set a field that controls how often the content updates to its slowest
 * value, or press a same-page opener ("Settings", "Control changes") and then the pause, stop or
 * hide control (or frequency field) it revealed. Each trial starts from a fresh load. A trial
 * that would leave the page (the URL changes) ends the fallback. Only a measured stop or
 * slow-down counts; returns the control that did it for each selector, and every control tried.
 */
async function tryFallbackControls(
  run: VisualRun,
  page: Page,
  opts: MotionOptions,
  entries: readonly MotionEntry[],
  baselineMs: number,
): Promise<{ works: Map<string, TriedControl>; tried: TriedControl[] }> {
  const { ctx } = run;
  const works = new Map<string, TriedControl>();
  const tried: TriedControl[] = [];
  const selectors = entries.map((e) => e.selector);
  const reload = async () => {
    await gotoAndSettle(page, ctx.url, opts.timeoutMs);
    await ensureHelpers(page);
  };
  // A trial reloads the page and watches once or twice more.
  const trialMs = opts.longMs * 2 + 5_000;
  if (run.timeLeft() < trialMs) return { works, tried };
  await reload();
  const controls = await page.evaluate(listFallbackControls, {
    selectors,
    remember: false,
    onlyNew: false,
  });
  const trials = planFallbackTrials(controls, MAX_FALLBACK_TRIALS);
  for (const [i, trial] of trials.entries()) {
    const open = entries.filter((e) => !works.has(e.selector));
    if (!open.length || run.timeLeft() < trialMs) break;
    try {
      if (i > 0) await reload();
      const url = withoutHash(page.url());
      let used: TriedControl;
      if (trial.kind === 'frequency') {
        used = { kind: 'frequency', selector: trial.field, name: trial.name, value: trial.value };
        tried.push(used);
        await applyFrequency(page, trial);
      } else {
        used = { kind: 'opener', selector: trial.opener, name: trial.name };
        tried.push(used);
        await page.evaluate(listFallbackControls, { selectors, remember: true, onlyNew: false });
        await page.locator(trial.opener).first().click({ timeout: 2_000 });
        await page.waitForTimeout(300);
        if (withoutHash(page.url()) !== url) break;
        const revealed = await page.evaluate(listFallbackControls, {
          selectors,
          remember: false,
          onlyNew: true,
        });
        const next = pickRevealedAction(revealed);
        if (!next) continue;
        if (next.kind === 'pause') {
          used.revealed = { selector: next.selector, name: next.name };
          await page.locator(next.selector).first().click({ timeout: 2_000 });
        } else {
          used.revealed = { selector: next.field, name: next.name };
          used.value = next.value;
          await applyFrequency(page, next);
        }
      }
      if (withoutHash(page.url()) !== url) break;
      for (const s of await settledEntries(page, opts, open, baselineMs)) works.set(s, used);
    } catch (err) {
      ctx.log.debug('motion: fallback control could not be checked', {
        trial,
        error: String(err),
      });
    }
  }
  return { works, tried };
}

/**
 * SC 2.2.2 on a separate page of the same browser context, so the other checks keep their page:
 *
 * 1. load with `prefers-reduced-motion: no-preference` (what most people get) and watch;
 * 2. for moving content with a pause/stop/hide-like control nearby, activate it and watch again;
 *    for content still moving, try a frequency field or a pause control behind a same-page opener
 *    (`tryFallbackControls`), each from a fresh load;
 * 3. for the rest, reload with `prefers-reduced-motion: reduce` and watch again, to know whether
 *    the motion honours the user setting.
 *
 * Default state only: motion is a property of the page, and the state explorer's states would
 * report the same thing again.
 */
export async function checkMotion(run: VisualRun, opts: MotionOptions): Promise<void> {
  const { ctx } = run;
  const page = await ctx.page.context().newPage();
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoAndSettle(page, ctx.url, opts.timeoutMs);
    await ensureHelpers(page);
    const first = await page.evaluate(sampleMotion, {
      shortMs: opts.shortMs,
      longMs: opts.longMs,
      maxEntries: opts.maxEntries,
    });
    const moving = pickMoving(first.entries, first.observeMs);
    if (!moving.length) return;

    const found = await page.evaluate(pauseControlCandidates, {
      selectors: moving.map((m) => m.selector),
      pattern: PAUSE_CONTROL_NAME.source,
      pagePattern: PAGE_PAUSE_CONTROL_NAME.source,
    });
    const control = new Map<string, { state: PauseControlState; selector: string; name: string }>();
    const clicked = new Set<string>();
    for (const f of found) {
      if (!f.control) continue;
      let state: PauseControlState = 'unverified';
      try {
        // One control may serve several moving things ("Pause all animations"): click it once.
        if (!clicked.has(f.control))
          await page.locator(f.control).first().click({ timeout: 2_000 });
        clicked.add(f.control);
        const entry = moving.find((m) => m.selector === f.selector);
        if (await page.evaluate(isGone, f.selector)) state = 'works';
        else if (entry?.source === 'animation') {
          if (await page.evaluate(animationsStopped, f.selector)) state = 'works';
        } else {
          const still = await movingNow(page, opts);
          const related = await page.evaluate(relatedTargets, { a: f.selector, others: still });
          if (!related) state = 'works';
        }
      } catch (err) {
        ctx.log.debug('motion: pause control could not be checked', {
          control: f.control,
          error: String(err),
        });
      }
      control.set(f.selector, { state, selector: f.control, name: f.name });
    }

    // No visible control stopped it: try a frequency field, or a pause control behind a
    // same-page opener (W3C ACT efbfc7 passed examples 4 and 5).
    let tried: TriedControl[] = [];
    const unresolved = moving.filter((m) => control.get(m.selector)?.state !== 'works');
    if (unresolved.length) {
      // A failed fallback must not cost the findings: they are reported as without it.
      const fallback = await tryFallbackControls(
        run,
        page,
        opts,
        unresolved,
        first.observeMs,
      ).catch((err: unknown) => {
        ctx.log.debug('motion: fallback controls could not be tried', { error: String(err) });
        return { works: new Map<string, TriedControl>(), tried: [] as TriedControl[] };
      });
      tried = fallback.tried;
      for (const [selector, used] of fallback.works) {
        control.set(selector, {
          state: 'works',
          selector: used.revealed?.selector ?? used.selector,
          name: used.revealed?.name ?? used.name,
        });
      }
    }

    const needReduced = moving.filter((m) => control.get(m.selector)?.state !== 'works');
    let reducedMoving: string[] = [];
    if (needReduced.length) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await gotoAndSettle(page, ctx.url, opts.timeoutMs);
      await ensureHelpers(page);
      reducedMoving = await movingNow(page, opts);
    }

    for (const m of needReduced) {
      const c = control.get(m.selector);
      const stopsWithReducedMotion = !(await page
        .evaluate(relatedTargets, { a: m.selector, others: reducedMoving })
        .catch(() => true));
      const tier = motionVerdict({ control: c?.state ?? 'none', stopsWithReducedMotion });
      if (!tier) continue;
      const what =
        m.source === 'animation'
          ? `This content is animated ${m.infinite ? 'forever' : `for ${Math.round((m.activeMs ?? 0) / 1000)} seconds`}`
          : m.inCarousel
            ? 'This carousel or ticker changes on its own'
            : 'This content keeps changing on its own';
      const reduced = stopsWithReducedMotion
        ? ' It stops only when the user has turned on "reduce motion" in their system settings.'
        : '';
      const triedNames = tried
        .slice(0, 3)
        .map((t) => `"${t.name}"`)
        .join(', ');
      const alsoTried = tried.length
        ? ` The engine also tried ${triedNames} (a setting for how often it updates, or a button that opens more controls), but the motion did not stop or slow down.`
        : '';
      const message = c
        ? `${what}, next to other content. The control "${c.name}" (\`${c.selector}\`) looks like it should pause, stop or hide it, but the motion continued after activating it.${alsoTried}${reduced}`
        : `${what}, next to other content, and there is no control to pause, stop or hide it.${alsoTried}${reduced} People with attention or reading difficulties are distracted, and people who read slowly cannot finish reading.`;
      await run.emit(motionWithoutPauseRule, {
        selector: m.selector,
        tier,
        message,
        ...(tier === 'needs-review'
          ? {
              question: c
                ? `Does "${c.name}" let users pause, stop or hide this moving content?`
                : 'Is there a way on the page for every user to pause, stop or hide this moving content (not only the system "reduce motion" setting)?',
            }
          : {}),
        evidence: {
          data: {
            source: m.source,
            infinite: m.infinite,
            activeMs: m.activeMs,
            bursts: m.bursts,
            observedMs: first.observeMs,
            inCarousel: m.inCarousel,
            pauseControl: c ? { selector: c.selector, name: c.name, state: c.state } : null,
            ...(tried.length ? { triedControls: tried } : {}),
            stopsWithReducedMotion,
          },
        },
      });
    }
  } finally {
    await page.close().catch(() => undefined);
  }
}
