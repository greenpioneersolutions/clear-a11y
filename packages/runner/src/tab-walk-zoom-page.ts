import {
  ensureHelpers,
  getCdpSession,
  gotoAndSettle,
  type CDPSession,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import { walkFocus, type WalkStop } from '@clear-a11y/engine-keyboard';
import {
  REFLOW_LAYOUT,
  TEXT_SIZE_FACTOR,
  type ComparedStop,
  type TabStopLoss,
  type ToggleFact,
  type WalkView,
  type ZoomMode,
  type ZoomWalkDeps,
} from './tab-walk-zoom.js';

/** Focusable elements and their ancestors looked at by the pre-check. */
const MAX_PRECHECK_ELEMENTS = 300;
/** Style rules looked at by the pre-check. */
const MAX_PRECHECK_RULES = 5_000;
/** Characters of each inline script looked at by the pre-check. */
const MAX_SCRIPT_CHARS = 50_000;
/** Focusable elements whose font size is compared before and after the text size change. */
const MAX_FONT_ELEMENTS = 200;
/** Least growth of a control's font size that counts as following the text size setting. */
const MIN_TEXT_GROWTH = 1.25;
/** Wait after a layout or text size change, for scripts that react to it (ResizeObserver, matchMedia). */
const LAYOUT_SETTLE_MS = 200;
/** Wait after pressing a toggle, for its content to show. */
const TOGGLE_SETTLE_MS = 250;

/** The address without its fragment: a same-page link or a router's hash change keeps the page. */
const withoutHash = (url: string): string => url.split('#')[0] ?? url;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const nextFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );

async function settleLayout(page: Page): Promise<void> {
  await nextFrames(page);
  await sleep(LAYOUT_SETTLE_MS);
  await nextFrames(page);
}

/**
 * Runs in the page. True when a narrower layout or bigger text could change what the keyboard
 * reaches: a focusable element, and a width media or container query, an inline script that
 * reads the window size, or a focusable element inside a box that hides its overflow. Pages with
 * none of these lay out their controls the same way at any width, so the extra walks are skipped.
 */
export function zoomWalkPrecheck([maxElements, maxRules, maxChars]: [
  number,
  number,
  number,
]): boolean {
  const focusable = Array.from(
    document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]',
    ),
  ).slice(0, maxElements);
  if (!focusable.length) return false;
  let rules = 0;
  const widthRule = (list: CSSRuleList): boolean => {
    for (const rule of Array.from(list)) {
      if (++rules > maxRules) return false;
      if (typeof CSSContainerRule !== 'undefined' && rule instanceof CSSContainerRule) return true;
      if (rule instanceof CSSMediaRule && rule.media.mediaText.includes('width')) return true;
      const inner = (rule as CSSGroupingRule).cssRules;
      if (inner && widthRule(inner)) return true;
    }
    return false;
  };
  for (const sheet of Array.from(document.styleSheets)) {
    if (sheet.media.mediaText.includes('width')) return true;
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      // A cross-origin sheet can't be read: assume it is responsive.
      return true;
    }
    if (widthRule(list)) return true;
  }
  for (const script of Array.from(document.scripts)) {
    if (script.src) continue;
    const text = (script.textContent ?? '').slice(0, maxChars);
    if (/matchMedia|ResizeObserver|innerWidth|clientWidth|resize/.test(text)) return true;
  }
  for (const el of focusable) {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/hidden|clip/.test(`${s.overflowX} ${s.overflowY}`)) return true;
    }
  }
  return false;
}

/** Runs in the page: font sizes of the first focusable elements, in px. */
function focusableFontSizes(max: number): number[] {
  return Array.from(
    document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]'),
  )
    .slice(0, max)
    .map((el) => parseFloat(getComputedStyle(el).fontSize) || 0);
}

/** Runs in the page: the browser's default text sizes (`font-size: medium`), in px. */
function defaultFontSizes(): { standard: number; fixed: number } {
  const read = (family: string): number => {
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;visibility:hidden;font-family:${family};font-size:medium`;
    d.textContent = 'x';
    document.documentElement.appendChild(d);
    const size = parseFloat(getComputedStyle(d).fontSize);
    d.remove();
    return size;
  };
  return { standard: read('serif'), fixed: read('monospace') };
}

/** True when at least one control's text grew with the setting (pure). */
export function textFollowsSetting(before: readonly number[], after: readonly number[]): boolean {
  return before.some((b, i) => b > 0 && (after[i] ?? 0) / b >= MIN_TEXT_GROWTH);
}

/**
 * Runs `fn` with the browser's default text sizes multiplied by `factor`, as when a person raises
 * the text size in Chromium's settings (CDP `Page.setFontSizes`, the method engine-visual's text
 * resize check uses). Undefined, without running `fn`, when CDP isn't there, the setting doesn't
 * change, or no control's text follows it (all in px: nothing can be lost to bigger text).
 */
export async function withDefaultTextSize<T>(
  page: Page,
  factor: number,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  const defaults = await page.evaluate(defaultFontSizes);
  const before = await page.evaluate(focusableFontSizes, MAX_FONT_ELEMENTS);
  let session: CDPSession;
  try {
    session = await getCdpSession(page);
  } catch {
    return undefined;
  }
  const set = (standard: number, fixed: number) =>
    session.send('Page.setFontSizes', {
      fontSizes: { standard: Math.round(standard), fixed: Math.round(fixed) },
    });
  try {
    try {
      await set(defaults.standard * factor, defaults.fixed * factor);
    } catch {
      return undefined;
    }
    await settleLayout(page);
    const now = await page.evaluate(defaultFontSizes);
    if (now.standard < defaults.standard * factor - 0.5) return undefined;
    const after = await page.evaluate(focusableFontSizes, MAX_FONT_ELEMENTS);
    if (!textFollowsSetting(before, after)) return undefined;
    return await fn();
  } finally {
    await set(defaults.standard, defaults.fixed).catch(() => undefined);
    await nextFrames(page).catch(() => undefined);
    await session.detach().catch(() => undefined);
  }
}

/**
 * Runs in the page: which of these elements may show other controls when pressed, how many of the
 * lost controls the part they control holds, and their names. Worth pressing: a menu button or
 * disclosure (`aria-expanded="false"`, a closed `<summary>`, `aria-haspopup`, `popovertarget`,
 * `commandfor`), a control with `aria-controls`, or a button whose name says it leads to more
 * ("Menu", "More", "Back to the list"). Other buttons are never pressed: they may do anything. A
 * button outside a form counts whatever its `type` (it defaults to `submit`).
 */
function toggleFacts({
  selectors,
  losses,
}: {
  selectors: string[];
  losses: { selector: string; name: string }[];
}): { selector: string; name: string; toggle: boolean; reveals: number; menuLike: boolean }[] {
  const h = window.__clearA11y;
  const leadsOn =
    /\b(menu|more|back|nav|navigation|show|open|expand|list|links|categories|filters?)\b/i;
  const menuWords = /\b(menu|navigation|nav|more)\b/i;
  const clean = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();
  const key = (v: string) => clean(v).toLowerCase();
  const nameOf = (e: Element): string => {
    const label = clean(e.getAttribute('aria-label'));
    if (label) return label;
    const by = e.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    const labels = (e as HTMLInputElement).labels;
    if (labels && labels.length) {
      const t = clean(Array.from(labels, (l) => l.textContent).join(' '));
      if (t) return t;
    }
    const text = clean((e as HTMLElement).innerText ?? e.textContent);
    if (text) return text;
    return clean(
      e.getAttribute('title') ??
        e.getAttribute('alt') ??
        e.getAttribute('placeholder') ??
        (e as HTMLInputElement).value,
    );
  };
  const lostEls = losses.map((l) => ({ el: h?.query(l.selector) ?? null, name: key(l.name) }));
  const FOCUSABLE =
    'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';
  /** Lost controls inside these targets: the element itself, or one with the same name. */
  const revealed = (targets: Element[]): number => {
    if (!targets.length) return 0;
    const names = new Set<string>();
    for (const t of targets)
      for (const c of Array.from(t.querySelectorAll(FOCUSABLE)).slice(0, 1_000))
        names.add(key(nameOf(c)));
    return lostEls.filter(
      (l) => (l.el && targets.some((t) => t.contains(l.el))) || (!!l.name && names.has(l.name)),
    ).length;
  };
  return selectors.map((selector) => {
    const el = h?.query(selector) ?? null;
    if (!el) return { selector, name: '', toggle: false, reveals: 0, menuLike: false };
    const name = nameOf(el).slice(0, 120);
    const popup = el.getAttribute('aria-haspopup');
    const details =
      el.tagName === 'SUMMARY' && el.parentElement instanceof HTMLDetailsElement
        ? el.parentElement
        : null;
    const ids = [
      ...(el.getAttribute('aria-controls') ?? '').split(/\s+/),
      el.getAttribute('popovertarget') ?? '',
      el.getAttribute('commandfor') ?? '',
    ].filter(Boolean);
    const targets = [
      ...ids.map((id) => document.getElementById(id)).filter((t): t is HTMLElement => !!t),
      ...(details && !details.open ? [details] : []),
    ];
    const button =
      (el.tagName === 'BUTTON' &&
        !((el as HTMLButtonElement).type === 'submit' && (el as HTMLButtonElement).form)) ||
      el.getAttribute('role') === 'button';
    const toggle =
      el.getAttribute('aria-expanded') === 'false' ||
      (!!details && !details.open) ||
      (popup !== null && popup !== 'false') ||
      el.hasAttribute('popovertarget') ||
      el.hasAttribute('commandfor') ||
      (button && (el.hasAttribute('aria-controls') || leadsOn.test(name)));
    return { selector, name, toggle, reveals: revealed(targets), menuLike: menuWords.test(name) };
  });
}

/** Runs in the page: puts focus on the element (true when it took it). */
function focusElement(selector: string): boolean {
  const el = window.__clearA11y?.query(selector);
  if (!(el instanceof HTMLElement)) return false;
  el.focus();
  return document.activeElement === el || el.contains(document.activeElement);
}

/**
 * Runs in the page: the losses the keyboard can reach now, by selector. A loss counts when its
 * own element is focusable and shown, or when a focusable, shown element has the same accessible
 * name (worked out like engine-keyboard's walker does: `aria-label`, `aria-labelledby`, labels,
 * text, then `title`, `alt`, `placeholder` or value).
 */
function reachableNow(losses: { selector: string; name: string }[]): string[] {
  const h = window.__clearA11y;
  if (!h) return [];
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const key = (s: string) => clean(s).toLowerCase();
  const nameOf = (e: Element): string => {
    const label = clean(e.getAttribute('aria-label'));
    if (label) return label;
    const by = e.getAttribute('aria-labelledby');
    if (by) {
      const t = clean(
        by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (t) return t;
    }
    const labels = (e as HTMLInputElement).labels;
    if (labels && labels.length) {
      const t = clean(Array.from(labels, (l) => l.textContent).join(' '));
      if (t) return t;
    }
    const text = clean((e as HTMLElement).innerText ?? e.textContent);
    if (text) return text;
    return clean(
      e.getAttribute('title') ??
        e.getAttribute('alt') ??
        e.getAttribute('placeholder') ??
        (e as HTMLInputElement).value,
    );
  };
  const usable = (el: Element | null): boolean =>
    !!el && h.isFocusable(el) && !el.closest('[inert]') && (el as HTMLElement).tabIndex >= 0;
  const wanted = new Map<string, string[]>();
  const out = new Set<string>();
  for (const l of losses) {
    if (usable(h.query(l.selector))) {
      out.add(l.selector);
      continue;
    }
    const k = key(l.name);
    if (!k) continue;
    wanted.set(k, [...(wanted.get(k) ?? []), l.selector]);
  }
  if (wanted.size) {
    const all = document.querySelectorAll(
      'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]',
    );
    for (const el of Array.from(all).slice(0, 3_000)) {
      if (!usable(el)) continue;
      const hit = wanted.get(key(nameOf(el)));
      if (!hit) continue;
      for (const s of hit) out.add(s);
    }
  }
  return [...out];
}

const toCompared = (s: WalkStop): ComparedStop => ({
  index: s.index,
  selector: s.selector,
  name: s.name,
  role: s.role,
  rect: s.rect,
  client: s.client,
  ...(s.clipped ? { clipped: true } : {}),
  ...(s.transparent ? { transparent: true } : {}),
  frame: s.frame,
  ...(s.dropped ? { dropped: true } : {}),
  hits: s.hits,
});

async function walk(ctx: PageContext, maxStops: number): Promise<WalkView> {
  const { page } = ctx;
  await ensureHelpers(page);
  await page.mouse.move(0, 0);
  const result = await walkFocus(page, { maxStops });
  return { stops: result.stops.map(toCompared), end: result.end };
}

async function inMode<T>(
  ctx: PageContext,
  mode: ZoomMode,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  const { page, viewport } = ctx;
  if (mode === 'text-size') {
    try {
      return await withDefaultTextSize(page, TEXT_SIZE_FACTOR, fn);
    } finally {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
    }
  }
  await page.setViewportSize({ width: REFLOW_LAYOUT.width, height: REFLOW_LAYOUT.height });
  try {
    await settleLayout(page);
    return await fn();
  } finally {
    await page
      .setViewportSize({ width: viewport.width, height: viewport.height })
      .catch(() => undefined);
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
  }
}

/** The step's browser half: engine-keyboard's walker, the viewport and CDP's text size setting. */
export const zoomWalkPageDeps: ZoomWalkDeps = {
  precheck: (ctx) =>
    ctx.page.evaluate(zoomWalkPrecheck, [
      MAX_PRECHECK_ELEMENTS,
      MAX_PRECHECK_RULES,
      MAX_SCRIPT_CHARS,
    ] as [number, number, number]),
  walk,
  inMode,
  async toggles(ctx, selectors, losses): Promise<ToggleFact[]> {
    try {
      await ensureHelpers(ctx.page);
      return await ctx.page.evaluate(toggleFacts, {
        selectors: [...selectors],
        losses: losses.map((l) => ({ selector: l.selector, name: l.name })),
      });
    } catch {
      return [];
    }
  },
  async open(ctx, selector) {
    const before = withoutHash(ctx.page.url());
    try {
      await ensureHelpers(ctx.page);
      if (!(await ctx.page.evaluate(focusElement, selector))) return true;
      await ctx.page.keyboard.press('Enter');
      await nextFrames(ctx.page);
      await sleep(TOGGLE_SETTLE_MS);
    } catch {
      // The press most likely loaded another document mid-read.
      return false;
    }
    return withoutHash(ctx.page.url()) === before;
  },
  async reachable(ctx, losses: readonly TabStopLoss[]) {
    try {
      await ensureHelpers(ctx.page);
      const found = await ctx.page.evaluate(
        reachableNow,
        losses.map((l) => ({ selector: l.selector, name: l.name })),
      );
      return new Set(found);
    } catch {
      return new Set<string>();
    }
  },
  async reload(ctx) {
    await gotoAndSettle(ctx.page, ctx.url, ctx.config.timeoutMs);
  },
};
