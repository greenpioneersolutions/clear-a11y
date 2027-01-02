import { gotoAndSettle, isSameDocument, type PageContext } from '@clear-a11y/browser';
import { isSafeToActivateOnFlow } from '@clear-a11y/core';
import { DOUBLE_CLICK_KEYS, type DoubleClickKey } from '../rules/double-click-only.js';
import { unsafeToPress } from './behavior-overlay.js';
import { restoreStorage, saveStorage } from './overlay-probe.js';
import { pageChange, sameResult, type PageChange, type PageSignature } from './page-change.js';
import { focusInView, nextFrames } from './page-scripts.js';
import { pressGuard } from './press-guard.js';
import { preparePage } from './screenshot.js';
import { replaceWindowOpen } from './window-open-guard.js';

/** Wait after moving the pointer, and between the two snapshots that prove the page is still. */
const SETTLE_MS = 150;
/** Wait after a click, double-click or key press before reading what it changed. */
const ACT_MS = 300;

declare global {
  interface Window {
    __ca11yOpened?: number;
  }
}

/**
 * Runs in the page: makes `window.open` do nothing and count its calls, so a probe can see that
 * an action tried to open a window without one opening. Installed with `replaceWindowOpen`, so a
 * page's own global `open` stays (#583): calling it opens no window and isn't counted.
 */
export function countWindowOpens(): void {
  const stub = () => {
    window.__ca11yOpened = (window.__ca11yOpened ?? 0) + 1;
    return null;
  };
  Object.defineProperty(stub, '__ca11yOpenStub', { value: true });
  window.open = stub;
}

/**
 * Runs in the page: what the page looks like now (`PageSignature`). The text hash is FNV-1a, the
 * same as `textHash` in page-change.ts.
 */
export function pageSignature(selector: string): PageSignature {
  const h = window.__clearA11y;
  const el = h?.query(selector) ?? null;
  const text = (document.body?.innerText ?? '').slice(0, 200_000);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let shown = 0;
  const all = document.body ? document.body.getElementsByTagName('*') : null;
  if (all) {
    const n = Math.min(all.length, 20_000);
    for (let i = 0; i < n; i++) if ((all.item(i)?.getClientRects().length ?? 0) > 0) shown++;
  }
  const attrs = [
    'class',
    'hidden',
    'open',
    'contenteditable',
    'aria-expanded',
    'aria-pressed',
    'aria-checked',
    'aria-selected',
    'aria-hidden',
  ];
  const target = el?.isConnected
    ? attrs.map((a) => `${a}=${el.getAttribute(a) ?? ''}`).join('|')
    : null;
  return {
    url: location.href,
    text: hash.toString(16).padStart(8, '0'),
    shown,
    target,
    opened: window.__ca11yOpened ?? 0,
  };
}

/**
 * Runs in the page: scrolls the element to the middle of the screen and returns a point on it
 * that the pointer can reach (the element, or something inside it, is drawn there). Null when it
 * is gone, has no size, or is covered.
 */
export function pointOn(selector: string): { x: number; y: number } | null {
  const el = window.__clearA11y?.query(selector) ?? null;
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y);
  return hit && (hit === el || el.contains(hit)) ? { x, y } : null;
}

/** What one action did on a fresh load. */
export interface ActionResult {
  change: PageChange | null;
  /** The page after the action (null when it left the document). */
  after: PageSignature | null;
}

interface ProbeRun {
  ctx: PageContext;
  base: string;
  navigations: { count: number };
}

/**
 * On a fresh load: rests the pointer on the element (so its hover effects are part of the
 * baseline), checks the page holds still, then clicks, double-clicks or (with focus on
 * `focusTarget`) presses a key, and reads what changed. Undefined when it couldn't be tried: the
 * element can't be reached by the pointer, focus can't be put on the target, or the page kept
 * changing on its own (a carousel, a clock).
 */
async function act(
  run: ProbeRun,
  selector: string,
  action:
    { kind: 'click' | 'dblclick' } | { kind: 'key'; key: DoubleClickKey; focusTarget: string },
): Promise<ActionResult | undefined> {
  const { page } = run.ctx;
  await gotoAndSettle(page, run.base, run.ctx.config.timeoutMs);
  await preparePage(page);
  await page.evaluate(() => {
    window.__ca11yOpened = 0;
  });
  await replaceWindowOpen(page, countWindowOpens);
  const point = await page.evaluate(pointOn, selector);
  if (!point) return undefined;
  await page.mouse.move(point.x, point.y);
  if (action.kind === 'key' && !(await page.evaluate(focusInView, action.focusTarget)))
    return undefined;
  await page.waitForTimeout(SETTLE_MS);
  const first = await page.evaluate(pageSignature, selector);
  await page.waitForTimeout(SETTLE_MS);
  const before = await page.evaluate(pageSignature, selector);
  if (pageChange(first, before)) return undefined;
  const navigationsBefore = run.navigations.count;
  if (action.kind === 'key') await page.keyboard.press(action.key);
  else if (action.kind === 'dblclick') await page.mouse.dblclick(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(ACT_MS);
  const after = isSameDocument(page.url(), run.base)
    ? await page
        .evaluate(nextFrames)
        .then(() => page.evaluate(pageSignature, selector))
        .catch(() => null)
    : null;
  const navigations = run.navigations.count - navigationsBefore;
  if (!after) {
    return {
      change: { url: true, text: false, shown: 0, target: false, opened: false, navigations },
      after: null,
    };
  }
  return { change: pageChange(before, after, navigations), after };
}

/** A click-not-focusable candidate to click. */
export interface ClickProbe {
  selector: string;
  name: string;
}

/** An element a double-click handler reacts to. */
export interface DoubleClickProbe {
  selector: string;
  name: string;
  focusTarget: string | null;
  nearbyControls: { selector: string; name: string }[];
}

/**
 * What a key did after a double-click changed the page: on the element (or the control around
 * it), or Enter on a button near it (`control`).
 */
export interface KeyTry {
  key: DoubleClickKey;
  /** The nearby button pressed, when the key was not pressed on the element itself. */
  control?: string;
  result: 'same' | 'other' | 'none';
}

export interface DoubleClickOutcome {
  change: PageChange | null;
  keys: KeyTry[];
}

export interface PointerProbeResult {
  /** What a click on each tried element changed (null: nothing). Missing: not tried. */
  clicks: Map<string, PageChange | null>;
  /** What a double-click on each tried element did, and the keys tried after it. */
  doubleClicks: Map<string, DoubleClickOutcome>;
  /** Elements left untried because the time budget ran out. */
  outOfTime: boolean;
}

/**
 * Clicks and double-clicks elements on fresh loads to see whether they do anything (F54), at
 * most `maxProbes` elements in all, clicks first, until `deadline`. After a double-click that
 * changed the page, when the element (or a control around it) takes focus, Enter, F2 and Space are
 * each pressed on it on a fresh load, then Enter on each button near it (an "Edit" button), until
 * one leaves the page as the double-click did. Elements
 * whose names say pressing them could change data or a setting (`unsafeToPress`) are never tried.
 *
 * As in the overlay probe: requests other than GET and HEAD are aborted, navigations away get an
 * empty `204` (and count as a change), `window.open` does nothing (and counts), and afterwards
 * cookies and storage are put back and the page is loaded again.
 */
export async function probePointerActions(
  ctx: PageContext,
  clicks: readonly ClickProbe[],
  doubleClicks: readonly DoubleClickProbe[],
  options: { maxProbes: number; deadline: number },
): Promise<PointerProbeResult> {
  const { page } = ctx;
  const result: PointerProbeResult = {
    clicks: new Map(),
    doubleClicks: new Map(),
    outOfTime: false,
  };
  // On a recorded flow's page (it runs only in a page's own state today, but stays safe if that
  // changes) nothing commit-like or nameless is pressed either (ADR 0035, Amendment 2).
  const pressable = (name: string) =>
    !unsafeToPress(name) && (ctx.flowStep !== true || isSafeToActivateOnFlow(name));
  const safe = <T extends { name: string }>(items: readonly T[]) =>
    items.filter((i) => pressable(i.name));
  const clickList = safe(clicks);
  const dblList = safe(doubleClicks);
  if (options.maxProbes <= 0 || (!clickList.length && !dblList.length)) return result;
  const base = page.url();
  const run: ProbeRun = { ctx, base, navigations: { count: 0 } };
  const guard = pressGuard(page, base, () => {
    run.navigations.count += 1;
  });
  const saved = await saveStorage(page).catch(() => null);
  let left = options.maxProbes;
  const timeUp = () => {
    if (Date.now() <= options.deadline) return false;
    result.outOfTime = true;
    return true;
  };
  const tryAction = (selector: string, action: Parameters<typeof act>[2]) =>
    act(run, selector, action).catch((err: unknown) => {
      ctx.log.debug('pointer probe failed', { selector, error: String(err) });
      return undefined;
    });
  try {
    await page.route('**/*', guard);
    for (const c of clickList) {
      if (left <= 0 || timeUp()) break;
      left -= 1;
      const r = await tryAction(c.selector, { kind: 'click' });
      if (r) result.clicks.set(c.selector, r.change);
    }
    for (const d of dblList) {
      if (left <= 0 || timeUp()) break;
      left -= 1;
      const r = await tryAction(d.selector, { kind: 'dblclick' });
      if (!r) continue;
      const outcome: DoubleClickOutcome = { change: r.change, keys: [] };
      result.doubleClicks.set(d.selector, outcome);
      if (!r.change || !r.after) continue;
      const dblAfter = r.after;
      // The element's own keys first, then Enter on each button near it.
      const tries: { key: DoubleClickKey; focusTarget: string; control?: string }[] = [
        ...(d.focusTarget
          ? DOUBLE_CLICK_KEYS.map((key) => ({ key, focusTarget: d.focusTarget as string }))
          : []),
        ...d.nearbyControls
          .filter((c) => pressable(c.name))
          .map((c) => ({ key: 'Enter' as const, focusTarget: c.selector, control: c.selector })),
      ];
      for (const t of tries) {
        if (timeUp()) break;
        const k = await tryAction(d.selector, {
          kind: 'key',
          key: t.key,
          focusTarget: t.focusTarget,
        });
        if (!k) continue;
        const same = !!k.change && !!k.after && sameResult(dblAfter, k.after);
        outcome.keys.push({
          key: t.key,
          ...(t.control ? { control: t.control } : {}),
          result: same ? 'same' : k.change ? 'other' : 'none',
        });
        if (same) break;
      }
    }
  } finally {
    await page.unroute('**/*', guard).catch(() => undefined);
    if (saved) await restoreStorage(page, saved).catch(() => undefined);
    await gotoAndSettle(page, base, ctx.config.timeoutMs)
      .then(() => preparePage(page))
      .catch((err: unknown) =>
        ctx.log.debug('reload after pointer probe failed', { error: String(err) }),
      );
  }
  return result;
}
