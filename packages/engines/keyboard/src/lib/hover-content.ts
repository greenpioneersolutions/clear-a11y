import { ensureHelpers, findHoverTriggers, type PageContext } from '@clear-a11y/browser';
import {
  classifyHoverOnlyContent,
  hasHoverText,
  hoverOnlyContentRule,
  hoverOnlyMessage,
  hoverShape,
  HoverShapeSampler,
  normalizeText,
  sameShownText,
  type HoverShapeFacts,
  type KeyboardTarget,
} from '../rules/hover-only-content.js';
import type { Draft } from './engine.js';
import { pointOn } from './pointer-probe.js';
import {
  attrLookup,
  cssContentText,
  isPseudoHidden,
  pseudoHoverTargets,
  readPseudoHoverRules,
  readPseudoStyle,
  resolvePseudoTooltips,
  type PseudoCandidate,
} from './pseudo-tooltips.js';

/** Wait for show delays and transitions after a hover; the longest wait for content on focus. */
const OPEN_MS = 350;
/** Longest wait after the pointer leaves for the content to go away (hide delays). */
const LEAVE_MS = 500;
const SETTLE_MS = 100;
/** How often a wait with an early exit checks the page. */
const POLL_MS = 50;
/** Candidates read per probe allowed, so triggers of a new shape late on the page still get one. */
const CANDIDATES_PER_PROBE = 3;
/** Most candidates read in all. */
const MAX_CANDIDATES = 40;

declare global {
  interface Window {
    __ca11yHoverBase?: WeakSet<Element>;
  }
}

/** Runs in the page: remembers which elements are showing now. */
export function markShownBaseline(): void {
  const h = window.__clearA11y;
  const seen = new WeakSet<Element>();
  if (h && document.body) {
    for (const el of Array.from(document.body.querySelectorAll('*')))
      if (h.isVisible(el)) seen.add(el);
  }
  window.__ca11yHoverBase = seen;
}

/** Content that appeared since `markShownBaseline`: outermost new elements with text, at most 5. */
export interface ShownContent {
  selectors: string[];
  texts: string[];
  /** It holds (or is) a link or a form control. */
  hasControls: boolean;
}

/**
 * Runs in the page: the outermost elements showing now that weren't at the baseline, with text,
 * leaving out `exclude` (the trigger) and the elements around it.
 */
export function freshShown(exclude: string): ShownContent {
  const h = window.__clearA11y;
  const before = window.__ca11yHoverBase;
  const out: ShownContent = { selectors: [], texts: [], hasControls: false };
  if (!h || !before || !document.body) return out;
  const skip = h.query(exclude);
  const fresh: Element[] = [];
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    if (before.has(el) || !h.isVisible(el)) continue;
    if (skip && el.contains(skip)) continue;
    fresh.push(el);
    if (fresh.length >= 500) break;
  }
  const set = new Set(fresh);
  const roots = fresh.filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
    return true;
  });
  const CONTROLS =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role=link], [role=button], [role=menuitem], [contenteditable=""], [contenteditable="true"]';
  for (const el of roots) {
    const text = ((el as HTMLElement).innerText ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    if (!text) continue;
    if (el.matches(CONTROLS) || el.querySelector(CONTROLS)) out.hasControls = true;
    out.selectors.push(h.selector(el));
    out.texts.push(text);
    if (out.selectors.length >= 5) break;
  }
  return out;
}

/** Runs in the page: is the pointer over `selector` (or something inside it)? */
export function isHovered(selector: string): boolean {
  const el = window.__clearA11y?.query(selector);
  return !!el && el.matches(':hover');
}

/** Runs in the page: is any of `selectors` showing? */
export function anyShown(selectors: string[]): boolean {
  const h = window.__clearA11y;
  return (
    !!h &&
    selectors.some((s) => {
      const el = h.query(s);
      return !!el && h.isVisible(el);
    })
  );
}

/** Runs in the page: none of `selectors` is showing. */
export function noneShown(selectors: string[]): boolean {
  const h = window.__clearA11y;
  return (
    !!h &&
    !selectors.some((s) => {
      const el = h.query(s);
      return !!el && h.isVisible(el);
    })
  );
}

/** Runs in the page: what `hoverShape` needs to know about each trigger (null when gone). */
export function hoverShapeFacts(selectors: string[]): (Omit<HoverShapeFacts, 'source'> | null)[] {
  const h = window.__clearA11y;
  return selectors.map((s) => {
    const el = h?.query(s);
    if (!el) return null;
    const p = el.parentElement;
    return {
      tag: el.tagName.toLowerCase(),
      classes: Array.from(el.classList),
      attributes: el.getAttributeNames().slice(0, 30),
      role: el.getAttribute('role') ?? '',
      parent: p ? `${p.tagName.toLowerCase()}.${Array.from(p.classList).sort().join('.')}` : '',
    };
  });
}

/**
 * Checks `check(selectors)` in the page right away, then every `POLL_MS` until it is true or
 * `timeoutMs` has passed. Waits with Node timers, so a clock the page installed can't stall it.
 * True when the check became true in time.
 */
async function pollUntil(
  page: PageContext['page'],
  check: (selectors: string[]) => boolean,
  selectors: string[],
  timeoutMs: number,
): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (await page.evaluate(check, selectors)) return true;
    const left = end - Date.now();
    if (left <= 0) return false;
    await page.waitForTimeout(Math.min(POLL_MS, left));
  }
}

/** Runs in the page: where a keyboard user would go to get what hovering `selector` shows. */
export function keyboardTargetOf(selector: string): {
  kind: KeyboardTarget;
  selector: string | null;
} {
  const h = window.__clearA11y;
  const el = h?.query(selector) ?? null;
  if (!h || !el) return { kind: 'none', selector: null };
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const tabbable = (c: Element | null | undefined): boolean =>
    !!c &&
    c.matches(FOCUSABLE) &&
    (c as HTMLElement).tabIndex >= 0 &&
    !(c as HTMLButtonElement).disabled &&
    !c.closest('[inert]') &&
    h.isVisible(c);
  if (tabbable(el)) return { kind: 'self', selector };
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (tabbable(p)) return { kind: 'ancestor', selector: h.selector(p) };
  }
  const control = (el.closest('label') as HTMLLabelElement | null)?.control ?? null;
  if (control && tabbable(control)) return { kind: 'label-control', selector: h.selector(control) };
  const inside = Array.from(el.querySelectorAll(FOCUSABLE)).find((c) => tabbable(c));
  if (inside) return { kind: 'descendant', selector: h.selector(inside) };
  return { kind: 'none', selector: null };
}

/**
 * Runs in the page: is `text` already available without hovering? True when it is in the
 * accessible name or description of the keyboard target (`aria-label`, `aria-labelledby`,
 * `aria-describedby`, `title`, the text of its labels), or when it is 20 characters or more and
 * shows on the page outside the hover content (`exclude`).
 */
export function textElsewhere(args: {
  text: string;
  target: string | null;
  exclude: string[];
}): boolean {
  const h = window.__clearA11y;
  if (!h) return false;
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const needle = norm(args.text);
  if (!needle) return false;
  const target = args.target ? h.query(args.target) : null;
  if (target) {
    const parts: string[] = [];
    const ids = (attr: string) => (target.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean);
    parts.push(target.getAttribute('aria-label') ?? '', target.getAttribute('title') ?? '');
    for (const id of [...ids('aria-labelledby'), ...ids('aria-describedby')])
      parts.push(document.getElementById(id)?.textContent ?? '');
    const labels = (target as HTMLInputElement).labels;
    if (labels) for (const l of Array.from(labels)) parts.push(l.innerText ?? '');
    if (parts.some((p) => norm(p).includes(needle))) return true;
  }
  if (needle.length < 20 || !document.body) return false;
  const skip = args.exclude.map((s) => h.query(s)).filter((e): e is Element => !!e);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let seen = '';
  for (let n = walker.nextNode(); n && seen.length < 200_000; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || skip.some((s) => s.contains(parent)) || !h.isVisible(parent)) continue;
    seen += ` ${n.textContent ?? ''}`;
  }
  return norm(seen).includes(needle);
}

/** Runs in the page: blurs whatever has focus. */
function blurActive(): void {
  (document.activeElement as HTMLElement | null)?.blur?.();
}

/**
 * keyboard/hover-only-content (2.1.1), default state only. Finds elements that show something on
 * hover (`findHoverTriggers`: stylesheet `:hover` rules, `aria-describedby` pointing at hidden
 * content, tooltip data attributes), at most `max`. For each, it rests the real pointer on it
 * and records the text that appeared; content with links or controls (menus, left to
 * keyboard/hover-link-unreachable) and content that stays after the pointer leaves are skipped.
 * Then it moves focus the way a keyboard user would to the trigger, the control around or inside
 * it, or the field its `<label>` labels (Shift+Tab and Tab back, so `:focus-visible` applies),
 * and checks the same text appears. It only moves the pointer and focus: nothing is clicked.
 */
export async function checkHoverOnlyContent(
  ctx: PageContext,
  max: number,
  deadline: number,
): Promise<{ drafts: Draft[]; outOfTime: boolean }> {
  const { page } = ctx;
  const drafts: Draft[] = [];
  if (max <= 0) return { drafts, outOfTime: false };
  // Tooltips drawn with CSS generated content first: read from the stylesheets, no hovering, and
  // the pointer probe can't see them (they aren't elements).
  const css = await checkPseudoTooltips(ctx, max, deadline).catch((err: unknown) => {
    ctx.log.debug('generated-content tooltip check failed', { error: String(err) });
    return { drafts: [] as Draft[], outOfTime: false };
  });
  drafts.push(...css.drafts);
  if (css.outOfTime) return { drafts, outOfTime: true };
  const fromCss = new Set(drafts.map((d) => d.selector));
  // More candidates than probes: copies of one component (`hoverShape`) are sampled, so the
  // probes reach triggers that look different further down the page.
  const triggers = await findHoverTriggers(page, {
    max: Math.min(max * CANDIDATES_PER_PROBE, MAX_CANDIDATES),
    sources: ['css', 'describedby', 'data-attr'],
    events: ['hover'],
  }).catch(() => []);
  const facts = await page
    .evaluate(
      hoverShapeFacts,
      triggers.map((t) => t.selector),
    )
    .catch(() => triggers.map(() => null));
  const sampler = new HoverShapeSampler(max);
  const reset = async () => {
    await page.mouse.move(0, 0);
    await page.evaluate(blurActive);
    await page.waitForTimeout(SETTLE_MS);
  };
  for (const [i, t] of triggers.entries()) {
    const f = facts[i];
    // A trigger whose facts couldn't be read is its own shape.
    const shape = f ? hoverShape({ ...f, source: t.source }) : `#${t.selector}`;
    if (fromCss.has(t.selector)) continue;
    const decision = sampler.decide(shape);
    if (decision === 'budget') break;
    if (decision === 'same-shape') continue;
    if (Date.now() > deadline) return { drafts, outOfTime: true };
    let reported = false;
    try {
      await reset();
      await page.evaluate(markShownBaseline);
      const point = await page.evaluate(pointOn, t.selector);
      if (!point) continue;
      // Straight to the trigger in one move: a path with steps crosses other elements on the
      // way, and hover content they show (a hint above) can shift the trigger out from under
      // the pointer. The second, 1px move fires mousemove handlers on the trigger itself.
      await page.mouse.move(point.x, point.y);
      await page.mouse.move(point.x + 1, point.y);
      await page.waitForTimeout(OPEN_MS);
      // What showed belongs to this trigger only while the pointer is still on it.
      if (!(await page.evaluate(isHovered, t.selector))) {
        ctx.log.debug('hover content check: pointer not on the trigger', { trigger: t.selector });
        continue;
      }
      const hovered = await page.evaluate(freshShown, t.selector);
      if (!hovered.selectors.length) continue;
      await page.mouse.move(0, 0);
      // Content that goes away at once (most tooltips) ends the wait early.
      const stayed = !(await pollUntil(page, noneShown, hovered.selectors, LEAVE_MS));
      const text = hovered.texts.join(' ');
      const target = await page.evaluate(keyboardTargetOf, t.selector);
      let shownOnFocus = false;
      if (!stayed && !hovered.hasControls && target.selector) {
        await reset();
        await page.evaluate(markShownBaseline);
        shownOnFocus = await focusShows(ctx, target.selector, hovered.selectors, text);
      }
      const elsewhere =
        !stayed && !hovered.hasControls && !shownOnFocus
          ? await page.evaluate(textElsewhere, {
              text,
              target: target.selector,
              exclude: hovered.selectors,
            })
          : false;
      const found = {
        text,
        hasControls: hovered.hasControls,
        stayedAfterLeave: stayed,
        keyboardTarget: target.kind,
        shownOnFocus,
        textElsewhere: elsewhere,
      };
      const tier = classifyHoverOnlyContent(found);
      if (!tier) continue;
      reported = true;
      drafts.push({
        rule: hoverOnlyContentRule,
        selector: t.selector,
        ...(t.name ? { name: t.name } : {}),
        tier,
        confidence: tier === 'likely' ? 0.75 : 0.45,
        message: hoverOnlyMessage({
          name: t.name,
          text,
          keyboardTarget: target.kind,
          textElsewhere: elsewhere,
        }),
        ...(tier === 'needs-review'
          ? {
              question:
                'The same words are on the page or in what a screen reader announces for this control. Can keyboard users who can see the screen get this information without hovering?',
            }
          : {}),
        evidence: {
          data: {
            trigger: t.selector,
            source: t.source,
            content: hovered.selectors,
            shownText: text,
            keyboardTarget: target.kind,
            ...(target.selector ? { focused: target.selector } : {}),
            shownOnFocus,
            textElsewhere: elsewhere,
          },
        },
      });
    } catch (err) {
      ctx.log.debug('hover content check failed', { trigger: t.selector, error: String(err) });
    } finally {
      sampler.record(shape, reported);
    }
  }
  if (sampler.sameShape > 0)
    ctx.log.debug('hover content check: copies of one trigger shape skipped', {
      skipped: sampler.sameShape,
    });
  await reset().catch(() => undefined);
  return { drafts, outOfTime: false };
}

/**
 * Moves focus to `target` with the keyboard where it can (Shift+Tab, then Tab back, so
 * `:focus-visible` rules apply), else with `focus()`. False when it can't take focus.
 */
async function keyboardFocus(ctx: PageContext, target: string): Promise<boolean> {
  const { page } = ctx;
  const focusOn = (sel: string) => {
    const h = window.__clearA11y;
    const el = h?.query(sel) as HTMLElement | null;
    el?.focus();
    return !!h && !!el && h.deepActive() === el;
  };
  const isActive = (sel: string) => {
    const h = window.__clearA11y;
    return !!h && h.deepActive() === h.query(sel);
  };
  if (!(await page.evaluate(focusOn, target))) return false;
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  if (!(await page.evaluate(isActive, target))) await page.evaluate(focusOn, target);
  return true;
}

/**
 * Moves focus to `target` the way a keyboard user would (`keyboardFocus`) and checks whether the
 * hover content (the same elements or the same text) shows.
 */
async function focusShows(
  ctx: PageContext,
  target: string,
  hoverSelectors: string[],
  hoverText: string,
): Promise<boolean> {
  const { page } = ctx;
  if (!(await keyboardFocus(ctx, target))) return false;
  // The same elements showing ends the wait early; text in new elements is compared after it.
  if (await pollUntil(page, anyShown, hoverSelectors, OPEN_MS)) return true;
  const focused = await page.evaluate(freshShown, target);
  return sameShownText(hoverText, focused.texts);
}

/**
 * keyboard/hover-only-content for tooltips drawn with CSS generated content (#193): a `:hover`
 * rule that shows the `::before` or `::after` of an element (`.tip:hover::after { content:
 * attr(data-tip) }`). Reads the stylesheets (`readPseudoHoverRules`), never hovers: for each
 * element such a rule applies to whose pseudo-element draws nothing now, the text the rule would
 * draw comes from its `content` (or the pseudo-element's own, when the hover rule only shows it).
 * Then focus moves the way a keyboard user's would to the hovered element, the control around or
 * inside it, or the field its `<label>` labels, and the pseudo-element must draw the same text.
 * At most `max` elements are focused, sampled by rule like the pointer probe.
 */
export async function checkPseudoTooltips(
  ctx: PageContext,
  max: number,
  deadline: number,
): Promise<{ drafts: Draft[]; outOfTime: boolean }> {
  const { page } = ctx;
  const drafts: Draft[] = [];
  const rules = await page.evaluate(readPseudoHoverRules);
  const targets = pseudoHoverTargets(rules);
  if (!targets.length) return { drafts, outOfTime: false };
  await ensureHelpers(page);
  const candidates: PseudoCandidate[] = await page.evaluate(resolvePseudoTooltips, {
    targets: targets.map(({ key, trigger, owner, relation, pseudo }) => ({
      key,
      trigger,
      owner,
      relation,
      pseudo,
    })),
    perTarget: 6,
    max: Math.min(max * CANDIDATES_PER_PROBE, MAX_CANDIDATES),
  });
  const byKey = new Map(targets.map((t) => [t.key, t]));
  const sampler = new HoverShapeSampler(max);
  const seen = new Set<string>();
  for (const c of candidates) {
    const rule = byKey.get(c.key);
    if (!rule || seen.has(c.trigger) || !isPseudoHidden(c.rest)) continue;
    const attr = attrLookup(c.attrs);
    const text = cssContentText(rule.content || c.rest.content, attr);
    // Text the element shows already, drawn again on hover (a text effect), isn't lost.
    if (!hasHoverText(text) || normalizeText(c.ownText).includes(normalizeText(text))) continue;
    const decision = sampler.decide(c.key);
    if (decision === 'budget') break;
    if (decision === 'same-shape') continue;
    if (Date.now() > deadline) return { drafts, outOfTime: true };
    let reported = false;
    try {
      await page.mouse.move(0, 0);
      await page.evaluate(blurActive);
      const target = await page.evaluate(keyboardTargetOf, c.trigger);
      let shownOnFocus = false;
      if (target.selector && (await keyboardFocus(ctx, target.selector))) {
        shownOnFocus = await pollPseudoText(ctx, c, text, attr);
      }
      const elsewhere = shownOnFocus
        ? false
        : await page.evaluate(textElsewhere, { text, target: target.selector, exclude: [] });
      const tier = classifyHoverOnlyContent({
        text,
        hasControls: false,
        stayedAfterLeave: false,
        keyboardTarget: target.kind,
        shownOnFocus,
        textElsewhere: elsewhere,
      });
      if (!tier) continue;
      reported = true;
      seen.add(c.trigger);
      drafts.push({
        rule: hoverOnlyContentRule,
        selector: c.trigger,
        ...(c.name ? { name: c.name } : {}),
        tier,
        confidence: tier === 'likely' ? 0.7 : 0.45,
        message: hoverOnlyMessage({
          name: c.name,
          text,
          keyboardTarget: target.kind,
          textElsewhere: elsewhere,
        }),
        ...(tier === 'needs-review'
          ? {
              question:
                'The same words are on the page or in what a screen reader announces for this control. Can keyboard users who can see the screen get this information without hovering?',
            }
          : {}),
        evidence: {
          data: {
            trigger: c.trigger,
            source: 'css-generated-content',
            cssRule: rule.selector,
            content: [`${c.owner}::${c.pseudo}`],
            shownText: text,
            keyboardTarget: target.kind,
            ...(target.selector ? { focused: target.selector } : {}),
            shownOnFocus,
            textElsewhere: elsewhere,
          },
        },
      });
    } catch (err) {
      ctx.log.debug('generated-content tooltip check failed', {
        trigger: c.trigger,
        error: String(err),
      });
    } finally {
      sampler.record(c.key, reported);
    }
  }
  await page.evaluate(blurActive).catch(() => undefined);
  return { drafts, outOfTime: false };
}

/**
 * Checks the pseudo-element of `c` right away, then every `POLL_MS` for up to `OPEN_MS`, and is
 * true once it draws text that holds `text` (or that `text` holds). Waits with Node timers.
 */
async function pollPseudoText(
  ctx: PageContext,
  c: PseudoCandidate,
  text: string,
  attr: (name: string) => string | undefined,
): Promise<boolean> {
  const { page } = ctx;
  const end = Date.now() + OPEN_MS;
  for (;;) {
    const style = await page.evaluate(readPseudoStyle, { selector: c.owner, pseudo: c.pseudo });
    if (style && !isPseudoHidden(style)) {
      const shown = cssContentText(style.content, attr);
      if (sameShownText(text, [shown])) return true;
    }
    const left = end - Date.now();
    if (left <= 0) return false;
    await page.waitForTimeout(Math.min(POLL_MS, left));
  }
}
