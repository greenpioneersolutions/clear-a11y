import type { Page } from 'playwright';
import { ensureHelpers } from './guard-helpers.js';
import type { PageHelpers } from './types.js';

/**
 * Shared hover and focus trigger discovery: the elements of a page that show hidden content when
 * the pointer rests on them (or focus moves into them). Any engine may use it; engine-states uses
 * it for keyboard/hover-link-unreachable (2.1.1), and engine-visual's hover checks (1.4.13) use it
 * next to sources of their own. See docs/decisions/2026-12-19-shared-hover-trigger-discovery.md
 * and docs/decisions/2026-12-20-hover-focus-content-controlled-clock.md.
 *
 * Discovery only finds candidates. It never hovers: callers move the pointer and diff what
 * became visible, because only that proves a trigger shows anything.
 */

/** Where a trigger was found. */
export type HoverTriggerSource =
  /** A stylesheet rule such as `nav li:hover > ul { display: block }`. */
  | 'css'
  /** A navigation list item whose own nested list of links is hidden (script-driven fly-outs). */
  | 'nested-list'
  /** `aria-describedby` pointing at content that is hidden now (a tooltip). */
  | 'describedby'
  /** `data-tooltip`, `data-tippy-content` or `data-bs-toggle="tooltip"`. */
  | 'data-attr';

/** Which interaction a CSS rule must react to for its trigger to count. */
export type HoverTriggerEvent = 'hover' | 'focus';

export const HOVER_TRIGGER_SOURCES: readonly HoverTriggerSource[] = [
  'css',
  'nested-list',
  'describedby',
  'data-attr',
];

export interface HoverTrigger {
  /** `window.__clearA11y.selector` of the trigger. */
  selector: string;
  source: HoverTriggerSource;
  /** Short visible text or `aria-label`, for messages (at most 80 characters). */
  name: string;
}

export interface HoverTriggerOptions {
  /** Most triggers returned, in document order within each source. Default 12. */
  max?: number;
  /** Sources to use, in priority order. Default: all of them. */
  sources?: readonly HoverTriggerSource[];
  /**
   * CSS pseudo-classes a rule must use for its trigger to count: `hover` (`:hover`) and/or
   * `focus` (`:focus`, `:focus-within`, `:focus-visible`). Default both.
   */
  events?: readonly HoverTriggerEvent[];
}

/** A CSS trigger: the part of a selector before the pseudo-class and what it reveals after it. */
export interface CssHoverTarget {
  /** e.g. `nav li` for `nav li:hover > ul`. */
  trigger: string;
  /** e.g. `> ul`, with the combinator that joins it to the trigger. */
  revealed: string;
}

const PSEUDO_SOURCE: Record<HoverTriggerEvent, string> = {
  hover: 'hover',
  focus: 'focus-within|focus-visible|focus',
};

const pseudoPattern = (events: readonly HoverTriggerEvent[], flags = ''): RegExp =>
  new RegExp(`:(?:${events.map((e) => PSEUDO_SOURCE[e]).join('|')})(?![\\w-])`, flags);

/** Splits a selector list at its top-level commas (not those inside `:is(...)` or `[...]`). Pure. */
export function splitSelectorList(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Splits one complex selector at its first hover (or focus) pseudo-class: `nav li:hover > ul`
 * gives `{ trigger: 'nav li', revealed: '> ul' }`. Returns undefined when the pseudo-class is on
 * the last compound (`a:hover`), because then the rule restyles the trigger itself and reveals
 * nothing else, or when nothing is left of the trigger. Pure.
 */
export function parseHoverSelector(
  selector: string,
  events: readonly HoverTriggerEvent[] = ['hover', 'focus'],
): CssHoverTarget | undefined {
  if (!events.length) return undefined;
  const m = pseudoPattern(events).exec(selector);
  if (!m) return undefined;
  let end = m.index + m[0].length;
  let depth = 0;
  while (end < selector.length) {
    const ch = selector.charAt(end);
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) break;
    end++;
  }
  const revealed = selector.slice(end).trim();
  if (!revealed) return undefined;
  // Every hover/focus pseudo-class goes, so the trigger selector matches at rest.
  const trigger = selector
    .slice(0, end)
    .replace(pseudoPattern(['hover', 'focus'], 'g'), '')
    .trim();
  if (!trigger || /[>+~]$/.test(trigger)) return undefined;
  return { trigger, revealed };
}

/**
 * The CSS triggers in a list of style-rule selector texts (rules that change how something is
 * shown under a hover or focus pseudo-class), without duplicates. Pure.
 */
export function cssHoverTargets(
  selectorTexts: readonly string[],
  events: readonly HoverTriggerEvent[] = ['hover', 'focus'],
): CssHoverTarget[] {
  const seen = new Set<string>();
  const out: CssHoverTarget[] = [];
  for (const text of selectorTexts) {
    for (const sel of splitSelectorList(text)) {
      const t = parseHoverSelector(sel, events);
      if (!t) continue;
      const key = `${t.trigger}\u0000${t.revealed}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

/**
 * Runs in the page (self-contained). Selector texts of the readable style rules, at any depth
 * (`@media`, `@supports`, nesting), that use `:hover` or a focus pseudo-class and set a property
 * that shows or moves content. Cross-origin stylesheets can't be read and are skipped.
 */
export function readRevealRules(): string[] {
  const reveal = [
    'display',
    'visibility',
    'opacity',
    'transform',
    'clip',
    'clip-path',
    'max-height',
    'height',
    'left',
    'top',
    'right',
    'bottom',
    'inset',
  ];
  const pseudo = /:(?:hover|focus-within|focus-visible|focus)(?![\w-])/;
  const out: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (pseudo.test(rule.selectorText) && reveal.some((p) => rule.style.getPropertyValue(p)))
          out.push(rule.selectorText);
      }
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
        visit((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      // Cross-origin stylesheet: its rules are not readable.
    }
  }
  return out;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). Resolves the trigger sources to
 * visible elements, in the order of `sources`, at most `max`. A CSS trigger counts only when
 * something its rule reveals is hidden now (or the rule's revealed part can't be resolved, as with
 * sibling combinators).
 */
export function resolveHoverTriggers(args: {
  css: CssHoverTarget[];
  max: number;
  sources: HoverTriggerSource[];
}): HoverTrigger[] {
  const H = window.__clearA11y as PageHelpers;
  const out: HoverTrigger[] = [];
  const seen = new Set<Element>();
  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label')?.trim();
    if (label) return label.slice(0, 80);
    const own = el.matches('li')
      ? (el.querySelector(':scope > a, :scope > button, :scope > span') ?? el)
      : el;
    return ((own as HTMLElement).innerText ?? own.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  };
  const add = (el: Element, source: HoverTriggerSource) => {
    if (out.length >= args.max || seen.has(el) || !H.isVisible(el)) return;
    seen.add(el);
    out.push({ selector: H.selector(el), source, name: nameOf(el) });
  };
  const all = (sel: string): Element[] => {
    try {
      return Array.from(document.body.querySelectorAll(sel));
    } catch {
      return [];
    }
  };
  const pseudo =
    /:(?:hover|focus-within|focus-visible|focus)(?![\w-])|::?(?:before|after|marker|placeholder|selection|backdrop|first-line|first-letter)(?![\w-])/g;
  const hiddenRevealed = (el: Element, revealed: string): boolean => {
    const rest = revealed.replace(pseudo, '').trim();
    if (/^[+~]/.test(rest)) return true; // siblings: can't scope the query to the trigger
    try {
      const found = el.querySelectorAll(`:scope ${rest}`);
      for (const r of Array.from(found)) if (!H.isVisible(r)) return true;
      return false;
    } catch {
      return true;
    }
  };
  if (!document.body) return out;
  for (const source of args.sources) {
    if (out.length >= args.max) break;
    if (source === 'css') {
      for (const t of args.css) {
        for (const el of all(t.trigger)) if (hiddenRevealed(el, t.revealed)) add(el, 'css');
      }
    } else if (source === 'nested-list') {
      const nav = 'nav, header, [role="navigation"], [role="banner"], [role="menubar"]';
      for (const li of all('li')) {
        if (!li.closest(nav)) continue;
        const nested = Array.from(li.children).some(
          (c) => c.querySelector('a[href]') && !H.isVisible(c),
        );
        if (nested) add(li, 'nested-list');
      }
    } else if (source === 'describedby') {
      for (const el of all('[aria-describedby]')) {
        const refs = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
        const hidden = refs.some((r) => {
          const d = document.getElementById(r);
          return d && !H.isVisible(d);
        });
        if (hidden) add(el, 'describedby');
      }
    } else if (source === 'data-attr') {
      for (const el of all('[data-tooltip], [data-tippy-content], [data-bs-toggle="tooltip"]'))
        add(el, 'data-attr');
    }
  }
  return out;
}

/**
 * Finds the hover (and focus) triggers of the page: CSS rules first, then the other sources, in
 * the order given. Reads the page only; it doesn't hover or focus anything.
 */
export async function findHoverTriggers(
  page: Page,
  options: HoverTriggerOptions = {},
): Promise<HoverTrigger[]> {
  const sources = [...(options.sources ?? HOVER_TRIGGER_SOURCES)];
  const events = options.events ?? ['hover', 'focus'];
  await ensureHelpers(page);
  const css = sources.includes('css')
    ? cssHoverTargets(await page.evaluate(readRevealRules), events)
    : [];
  return page.evaluate(resolveHoverTriggers, { css, max: options.max ?? 12, sources });
}
