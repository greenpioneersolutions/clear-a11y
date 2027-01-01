import { ensureHelpers, type Locator, type Page } from '@clear-a11y/browser';
import type { FlowStep } from '@clear-a11y/core';
import { exactTextPattern, targetLocator } from '@clear-a11y/crawler';
import {
  actsOnTarget,
  type JourneyPageReads,
  type StepTargetIdentity,
  type StepTargetState,
  type TargetMeasure,
} from './text-spacing-journey.js';
import { withTimeout } from './timeout.js';

/**
 * The page reads of the text spacing journey check (ADR 0035, Amendment 6), on a journey replay's
 * page once its request guard is on. They only read the page (and scroll the window to the target,
 * as `visual/text-spacing-control-lost` does); they never click, type or press anything, and
 * never read a field's value.
 */

/** Longest one read may take; a page that doesn't answer gives no result. */
const READ_TIMEOUT_MS = 5_000;

/** Most characters of a name read from the page. */
const MAX_NAME = 200;

/** The locator for what the step acts on or waits for, built as the flow's own replay builds it. */
function stepLocator(page: Page, step: FlowStep): Locator | undefined {
  try {
    if (step.do === 'waitFor') {
      if (step.target) return targetLocator(page, step.target);
      if (step.text !== undefined) return page.getByText(exactTextPattern(step.text));
      return undefined;
    }
    if (step.do === 'press') return step.target ? targetLocator(page, step.target) : undefined;
    if ('target' in step) return targetLocator(page, step.target);
    return undefined;
  } catch {
    // A css target the replay refuses: nothing to read.
    return undefined;
  }
}

/**
 * Runs in the page. The hit test at the element's centre, after scrolling the window (and only the
 * window) to it when its centre is outside, as `visual/text-spacing-control-lost` samples a
 * control: a box that hides its overflow is never scrolled, so a control pushed out of one stays
 * out. Self-contained; uses `window.__clearA11y` (`ensureHelpers`) for the covering element's
 * selector.
 */
function measureHit(el: Element): TargetMeasure {
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const centre = (): { x: number; y: number } => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const outside = (p: { x: number; y: number }): boolean =>
    p.x < 0 || p.y < 0 || p.x >= vw || p.y >= vh;
  let at = centre();
  if (outside(at)) {
    window.scrollTo({
      left: window.scrollX + at.x - vw / 2,
      top: window.scrollY + at.y - vh / 2,
      behavior: 'instant',
    });
    at = centre();
  }
  // The nearest ancestor whose padding box leaves the centre out: clipped, or scrollable.
  let clipped = false;
  let scrolls = false;
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    const cs = getComputedStyle(n);
    const ox = cs.overflowX !== 'visible';
    const oy = cs.overflowY !== 'visible';
    if (!ox && !oy) continue;
    const r = n.getBoundingClientRect();
    const left = r.left + n.clientLeft;
    const top = r.top + n.clientTop;
    const outX = ox && (at.x < left || at.x >= left + n.clientWidth);
    const outY = oy && (at.y < top || at.y >= top + n.clientHeight);
    if (!outX && !outY) continue;
    const overflow = outX ? cs.overflowX : cs.overflowY;
    if (overflow === 'auto' || overflow === 'scroll') scrolls = true;
    else clipped = true;
    break;
  }
  if (outside(at)) return { inView: false, clipped, scrolls, hit: 'none' };
  let hit = document.elementFromPoint(at.x, at.y);
  // Into open shadow roots, as the page's own hit test goes.
  for (let depth = 0; hit?.shadowRoot && depth < 20; depth++) {
    const inner: Element | null = hit.shadowRoot.elementFromPoint(at.x, at.y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  const found = hit;
  if (!found) return { inView: true, clipped, scrolls, hit: 'none' };
  const parts: Element[] = [el];
  if (el instanceof HTMLInputElement && el.labels) parts.push(...Array.from(el.labels));
  if (el instanceof HTMLLabelElement && el.control) parts.push(el.control);
  if (parts.some((p) => p === found || p.contains(found))) {
    return { inView: true, clipped, scrolls, hit: 'self' };
  }
  if (found.contains(el)) return { inView: true, clipped, scrolls, hit: 'through' };
  const helpers = window.__clearA11y;
  return {
    inView: true,
    clipped,
    scrolls,
    hit: 'other',
    coveredBy: helpers ? helpers.selector(found) : found.localName,
  };
}

/**
 * Runs in the page. The element's selector, role (explicit, or implicit for common elements) and
 * name (aria-label, aria-labelledby, a field's labels, or for other elements their text, alt or
 * title), each cut to `max` characters. A field's value and an editable region's text are never
 * read. Self-contained; uses `window.__clearA11y` (`ensureHelpers`) for the selector.
 */
function readIdentity(el: Element, max: number): StepTargetIdentity {
  const helpers = window.__clearA11y;
  const selector = helpers ? helpers.selector(el) : el.localName;
  const tag = el.localName;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  const buttonInput = tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type);
  const explicit = (el.getAttribute('role') ?? '').trim().split(' ')[0] ?? '';
  const implicit = (): string => {
    if ((tag === 'a' || tag === 'area') && el.hasAttribute('href')) return 'link';
    if (tag === 'button' || buttonInput || tag === 'summary') return 'button';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') {
      const s = el as HTMLSelectElement;
      return s.multiple || s.size > 1 ? 'listbox' : 'combobox';
    }
    if (tag === 'input') {
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      if (['text', 'email', 'tel', 'url', 'password'].includes(type)) return 'textbox';
      return '';
    }
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'img' && el.hasAttribute('alt')) return 'img';
    return '';
  };
  const role = explicit || implicit();
  const field =
    (el instanceof HTMLElement && el.isContentEditable) ||
    tag === 'textarea' ||
    tag === 'select' ||
    (tag === 'input' && !buttonInput) ||
    ['textbox', 'searchbox', 'combobox', 'spinbutton', 'listbox', 'slider'].includes(role);
  const clean = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, max);
  const labelledBy = (el.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .filter((id) => id.length > 0)
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ');
  const labels =
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
      ? Array.from(el.labels ?? [])
          .map((l) => l.textContent ?? '')
          .join(' ')
      : '';
  const own = field
    ? labels
    : buttonInput
      ? (el.getAttribute('value') ?? el.getAttribute('alt') ?? '')
      : (el.textContent ?? '');
  const name = [
    el.getAttribute('aria-label') ?? '',
    labelledBy,
    own,
    field ? '' : (el.getAttribute('alt') ?? ''),
    el.getAttribute('title') ?? '',
  ]
    .map(clean)
    .find((n) => n.length > 0);
  return { selector, ...(role ? { role } : {}), ...(name ? { name } : {}) };
}

/**
 * The step's target on the spacing replay's page where the step failed: how many elements match
 * (shown or not), how many are visible, and for a step that acts on its target and has exactly one
 * visible match, its hit test. Undefined when it can't be read.
 */
export async function measureStepTarget(
  page: Page,
  step: FlowStep,
): Promise<StepTargetState | undefined> {
  const loc = stepLocator(page, step);
  if (!loc) return undefined;
  return withTimeout(
    (async (): Promise<StepTargetState> => {
      const found = await loc.count();
      const shown = loc.filter({ visible: true });
      const visible = await shown.count();
      if (found === 0 || visible !== 1 || !actsOnTarget(step)) return { found, visible };
      await ensureHelpers(page);
      const measure = await shown.first().evaluate(measureHit);
      return { found, visible, measure };
    })(),
    READ_TIMEOUT_MS,
    'text spacing check: reading the step target',
  ).catch(() => undefined);
}

/**
 * The element the control replay's step acts on (read before the step acts) or waited for (read
 * after the wait): for a step that acts, exactly one visible match, as the replay itself requires;
 * for a wait, the first visible match. It waits up to `waitMs` for one to show. Undefined when
 * there is none or it can't be read.
 */
export async function identifyStepTarget(
  page: Page,
  step: FlowStep,
  waitMs: number,
): Promise<StepTargetIdentity | undefined> {
  const loc = stepLocator(page, step);
  if (!loc) return undefined;
  const shown = loc.filter({ visible: true });
  if (waitMs > 0) {
    await shown
      .first()
      .waitFor({ state: 'visible', timeout: waitMs })
      .catch(() => undefined);
  }
  return withTimeout(
    (async (): Promise<StepTargetIdentity | undefined> => {
      const count = await shown.count();
      if (count === 0 || (actsOnTarget(step) && count !== 1)) return undefined;
      await ensureHelpers(page);
      return shown.first().evaluate(readIdentity, MAX_NAME);
    })(),
    READ_TIMEOUT_MS,
    'text spacing check: reading the step target',
  ).catch(() => undefined);
}

/** The real page reads. */
export const journeyPageReads: JourneyPageReads = {
  measure: measureStepTarget,
  identify: identifyStepTarget,
};
