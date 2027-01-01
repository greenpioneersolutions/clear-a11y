import type { Locator, Page } from '@clear-a11y/browser';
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

/** What `readTarget` is asked for. */
type TargetRead = { kind: 'measure' } | { kind: 'identity'; max: number };

/**
 * Runs in the page, self-contained (no imports, no closures over module scope, and no helpers the
 * page could have defined: see `selectorOf`).
 *
 * `measure`: the hit test at the element's centre, after scrolling the window (and only the
 * window) to it when its centre is outside, as `visual/text-spacing-control-lost` samples a
 * control: a box that hides its overflow is never scrolled, so a control pushed out of one stays
 * out.
 *
 * `identity`: the element's selector, role (explicit, or implicit for common elements) and name
 * (aria-label, aria-labelledby, a field's labels, or for other elements their text, alt or title),
 * each cut to `max` characters. A field's value and an editable region's text are never read.
 */
function readTarget(el: Element, read: TargetRead): TargetMeasure | StepTargetIdentity {
  // The element's selector, built as `window.__clearA11y.selector` builds it (`#id` when unique,
  // otherwise a short CSS path) but by this function itself: a page can define its own
  // `__clearA11y` object, and what it returns must not become evidence.
  const esc = (v: string): string => {
    let out = '';
    for (let i = 0; i < v.length; i++) {
      const c = v.charCodeAt(i);
      const ch = v.charAt(i);
      if (c === 0) out += '\uFFFD';
      else if (
        (c >= 1 && c <= 0x1f) ||
        c === 0x7f ||
        (i === 0 && c >= 48 && c <= 57) ||
        (i === 1 && c >= 48 && c <= 57 && v.charCodeAt(0) === 45)
      ) {
        out += `\\${c.toString(16)} `;
      } else if (i === 0 && v.length === 1 && c === 45) out += `\\${ch}`;
      else if (
        c >= 0x80 ||
        c === 45 ||
        c === 95 ||
        (c >= 48 && c <= 57) ||
        (c >= 65 && c <= 90) ||
        (c >= 97 && c <= 122)
      ) {
        out += ch;
      } else out += `\\${ch}`;
    }
    return out;
  };
  const selectorOf = (target: Element): string => {
    if (target === document.documentElement) return 'html';
    if (target === document.body) return 'body';
    const parts: string[] = [];
    let node: Element | null = target;
    while (node && node !== document.documentElement) {
      if (node.id && document.querySelectorAll(`#${esc(node.id)}`).length === 1) {
        parts.unshift(`#${esc(node.id)}`);
        break;
      }
      const tag = node.tagName.toLowerCase();
      const parent: Element | null = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const name = node.tagName;
      const same = Array.from(parent.children).filter((c) => c.tagName === name);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
      node = parent === document.body ? null : parent;
      if (parent === document.body) parts.unshift('body');
    }
    return parts.join(' > ').slice(0, 300);
  };

  if (read.kind === 'identity') return readIdentity(read.max);
  return measureHit();

  function measureHit(): TargetMeasure {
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
    return { inView: true, clipped, scrolls, hit: 'other', coveredBy: selectorOf(found) };
  }

  function readIdentity(max: number): StepTargetIdentity {
    const selector = selectorOf(el);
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
}

/** Most characters of a selector kept from a page read. */
const MAX_SELECTOR = 300;

/** Most characters of a role kept from a page read. */
const MAX_ROLE = 40;

const HITS: readonly TargetMeasure['hit'][] = ['self', 'through', 'none', 'other'];

/** A string cut to `max` characters, or undefined for anything else or an empty string. */
function shortText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.slice(0, max);
  return text.length > 0 ? text : undefined;
}

/**
 * Checks a `measure` read in Node: `readTarget` runs in the page's own JavaScript, whose built-ins
 * (`String.prototype.slice`, `Array.prototype.join`) the page can replace, so nothing it returns
 * is trusted for type or length. Pure. Undefined when it isn't a measure.
 */
export function checkedMeasure(raw: unknown): TargetMeasure | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const hit = HITS.find((h) => h === r['hit']);
  if (!hit) return undefined;
  const coveredBy = hit === 'other' ? shortText(r['coveredBy'], MAX_SELECTOR) : undefined;
  return {
    inView: r['inView'] === true,
    clipped: r['clipped'] === true,
    scrolls: r['scrolls'] === true,
    hit,
    ...(coveredBy ? { coveredBy } : {}),
  };
}

/**
 * Checks an `identity` read in Node (see `checkedMeasure`): a string selector, a role of letters
 * only, and a name, each cut short. Pure. Undefined without a selector.
 */
export function checkedIdentity(raw: unknown): StepTargetIdentity | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const selector = shortText(r['selector'], MAX_SELECTOR);
  if (!selector) return undefined;
  const roleText = shortText(r['role'], MAX_ROLE);
  const role = roleText && /^[a-z]+$/.test(roleText) ? roleText : undefined;
  const name = shortText(r['name'], MAX_NAME);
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
      const raw: unknown = await shown
        .first()
        .evaluate(readTarget, { kind: 'measure' } as TargetRead);
      const measure = checkedMeasure(raw);
      return measure ? { found, visible, measure } : { found, visible };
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
      const raw: unknown = await shown.first().evaluate(readTarget, {
        kind: 'identity',
        max: MAX_NAME,
      } as TargetRead);
      return checkedIdentity(raw);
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
