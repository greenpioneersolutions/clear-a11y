import {
  parseHoverSelector,
  splitSelectorList,
  type HoverTriggerEvent,
  type Page,
} from '@clear-a11y/browser';

/**
 * Hover and focus triggers inside open shadow roots (web components, #211 lead 1). The shared
 * discovery (`findHoverTriggers` in `@clear-a11y/browser`) reads `document.styleSheets` only, and
 * a shadow root's own `<style>` elements and adopted style sheets never appear there. This reads
 * each open shadow root's rules (through `window.__ca11yShadowWalk`), finds the ones that reveal
 * something on hover or focus, and resolves them to elements:
 *
 * - `:host(:hover) .tip` and `:host(:focus-within) .tip`: the shadow host is the trigger.
 * - `.help:hover + .tip` inside the shadow root: the element in the root is the trigger.
 *
 * Closed shadow roots can't be read by page scripts, so they aren't. Triggers are found only;
 * hover.ts hovers and focuses them and diffs what became visible, as for any other trigger.
 */

/** A hover or focus rule of a shadow root, split like `CssHoverTarget`. */
export interface ShadowHoverTarget {
  /** True for `:host(:hover) ...`: the shadow host is the trigger and `trigger` is empty. */
  host: boolean;
  /** The trigger, scoped to the shadow root (e.g. `.help` for `.help:hover + .tip`). */
  trigger: string;
  /** What the rule reveals, with the combinator that joins it to the trigger. */
  revealed: string;
}

/** Selectors longer than this are skipped: no real hover rule is, and parsing stays cheap. */
export const MAX_SHADOW_SELECTOR_LENGTH = 1_000;

const PSEUDO_SOURCE: Record<HoverTriggerEvent, string> = {
  hover: 'hover',
  focus: 'focus-within|focus-visible|focus',
};

/** One alternation and a lookahead, no nested quantifiers: linear on any input. */
const pseudoPattern = (events: readonly HoverTriggerEvent[]): RegExp =>
  new RegExp(`:(?:${events.map((e) => PSEUDO_SOURCE[e]).join('|')})(?![\\w-])`);

/**
 * Pure: the index of the `)` that closes the `(` at `open`, skipping brackets and quoted strings,
 * or -1 when it isn't closed. One pass over the text.
 */
export function closingParen(text: string, open: number): number {
  if (text.charAt(open) !== '(') return -1;
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i++) {
    const ch = text.charAt(i);
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') {
      depth--;
      if (depth === 0) return ch === ')' ? i : -1;
    }
  }
  return -1;
}

const isSpace = (ch: string) =>
  ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r' || ch === '\f';

/** Pure: `text` without leading white space and at most one leading `>` child combinator. */
function dropLeadingChild(text: string): string {
  let i = 0;
  while (i < text.length && isSpace(text.charAt(i))) i++;
  if (text.charAt(i) === '>') i++;
  while (i < text.length && isSpace(text.charAt(i))) i++;
  return text.slice(i);
}

/**
 * Pure: splits one complex selector from a shadow root's style sheet into its trigger and what it
 * reveals. `:host(:hover) .tip` (or `:host(.open:focus-within) > .tip`) makes the host the
 * trigger; a selector that starts with another `:host` or `:host(...)` compound has it removed,
 * and the rest is split like a document rule (`parseHoverSelector`): `:host .help:hover + .tip`
 * gives `{ trigger: '.help', revealed: '+ .tip' }`. Undefined when the rule only restyles its
 * trigger (`:host(:hover)`, `:host(:hover)::after`, `button:hover`), reacts to neither event, or
 * is longer than `MAX_SHADOW_SELECTOR_LENGTH`.
 */
export function parseShadowHoverSelector(
  selector: string,
  events: readonly HoverTriggerEvent[] = ['hover', 'focus'],
): ShadowHoverTarget | undefined {
  if (!events.length || selector.length > MAX_SHADOW_SELECTOR_LENGTH) return undefined;
  let rest = selector.trim();
  if (rest.startsWith(':host(')) {
    const close = closingParen(rest, 5);
    if (close < 0) return undefined;
    const inner = rest.slice(6, close);
    const after = rest.slice(close + 1);
    if (pseudoPattern(events).test(inner)) {
      // What follows must be a descendant or child: `:host(:hover)::after` styles the host itself,
      // and the host has no siblings inside its own shadow root.
      const first = after.charAt(0);
      if (!isSpace(first) && first !== '>') return undefined;
      const revealed = after.trim();
      if (!revealed || revealed === '>') return undefined;
      return { host: true, trigger: '', revealed };
    }
    rest = after;
  } else if (rest.startsWith(':host') && (isSpace(rest.charAt(5)) || rest.charAt(5) === '>')) {
    rest = rest.slice(5);
  } else if (rest.startsWith(':host')) {
    // `:host-context(...)` and the like: the host's surroundings, not readable from the root.
    return undefined;
  }
  rest = dropLeadingChild(rest);
  if (!rest) return undefined;
  const t = parseHoverSelector(rest, events);
  return t ? { host: false, trigger: t.trigger, revealed: t.revealed } : undefined;
}

/** Pure: the triggers in a shadow root's reveal-rule selector texts, without duplicates. */
export function shadowHoverTargets(
  selectorTexts: readonly string[],
  events: readonly HoverTriggerEvent[] = ['hover', 'focus'],
): ShadowHoverTarget[] {
  const seen = new Set<string>();
  const out: ShadowHoverTarget[] = [];
  for (const text of selectorTexts) {
    if (text.length > MAX_SHADOW_SELECTOR_LENGTH * 4) continue;
    for (const sel of splitSelectorList(text)) {
      const t = parseShadowHoverSelector(sel, events);
      if (!t) continue;
      const key = `${t.host ? 1 : 0}\u0000${t.trigger}\u0000${t.revealed}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

/** The reveal rules of the open shadow roots: one list per distinct set, and the hosts using it. */
export interface ShadowRevealRules {
  sheets: string[][];
  hosts: { selector: string; sheet: number }[];
}

/**
 * Runs in the page (self-contained; needs `ensureProbe`). For each open shadow root, at most
 * `maxHosts`, the selector texts of its style rules (its `<style>` and `<link>` sheets and its
 * adopted style sheets, at any depth) that use `:hover` or a focus pseudo-class and set a property
 * that shows or moves content. Copies of one component share a list.
 */
export function readShadowRevealRules(maxHosts: number): ShadowRevealRules {
  const H = window.__clearA11y as NonNullable<Window['__clearA11y']>;
  const S = window.__ca11yShadowWalk;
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
  const sheets: string[][] = [];
  const keys = new Map<string, number>();
  const hosts: { selector: string; sheet: number }[] = [];
  const read = (root: ShadowRoot): string[] => {
    const out: string[] = [];
    const visit = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        const style = rule as CSSStyleRule;
        if (
          typeof style.selectorText === 'string' &&
          style.style &&
          pseudo.test(style.selectorText) &&
          reveal.some((p) => style.style.getPropertyValue(p))
        )
          out.push(style.selectorText);
        const nested = (rule as CSSGroupingRule).cssRules;
        if (nested) visit(nested);
      }
    };
    const list = [
      ...Array.from(root.styleSheets ?? []),
      ...Array.from(root.adoptedStyleSheets ?? []),
    ];
    for (const sheet of list) {
      try {
        visit(sheet.cssRules);
      } catch {
        // A cross-origin sheet linked into the root: its rules are not readable.
      }
    }
    return out;
  };
  if (!document.body || !S) return { sheets, hosts };
  for (const el of S.elements(document)) {
    if (hosts.length >= maxHosts) break;
    const root = el.shadowRoot;
    if (!root) continue;
    const rules = read(root);
    if (!rules.length) continue;
    const key = rules.join('\n');
    let sheet = keys.get(key);
    if (sheet === undefined) {
      sheet = sheets.length;
      sheets.push(rules);
      keys.set(key, sheet);
    }
    hosts.push({ selector: H.deepSelector(el), sheet });
  }
  return { sheets, hosts };
}

/**
 * Runs in the page (self-contained; needs `ensureProbe`). Resolves the parsed rules to visible
 * elements, at most `max`, as `deepSelector` strings (`host >>> path`). A rule counts only when
 * something it reveals is hidden now, or when that can't be told (siblings, `::slotted`).
 */
export function resolveShadowHoverTriggers(args: {
  targets: ShadowHoverTarget[][];
  hosts: { selector: string; sheet: number }[];
  max: number;
}): string[] {
  const H = window.__clearA11y as NonNullable<Window['__clearA11y']>;
  const out: string[] = [];
  const seen = new Set<Element>();
  const strip =
    /:(?:hover|focus-within|focus-visible|focus)(?![\w-])|::?(?:before|after|marker|placeholder|selection|backdrop|first-line|first-letter)(?![\w-])/g;
  const hiddenUnder = (scope: Element | ShadowRoot, revealed: string, scoped: boolean): boolean => {
    let rest = revealed.replace(strip, '').trim();
    const first = rest.charAt(0);
    if (first === '+' || first === '~') return true; // siblings: can't scope the query
    // From the host, a child of the root is any element of it here (an over-count only costs a
    // hover that shows nothing).
    if (!scoped && first === '>') rest = rest.slice(1).trim();
    try {
      const found = scope.querySelectorAll(scoped ? `:scope ${rest}` : rest);
      for (const r of Array.from(found)) if (!H.isVisible(r)) return true;
      return false;
    } catch {
      return true;
    }
  };
  const add = (el: Element) => {
    if (out.length >= args.max || seen.has(el) || !H.isVisible(el)) return;
    seen.add(el);
    out.push(H.deepSelector(el));
  };
  for (const h of args.hosts) {
    if (out.length >= args.max) break;
    const host = H.query(h.selector);
    const root = host?.shadowRoot;
    if (!host || !root) continue;
    for (const t of args.targets[h.sheet] ?? []) {
      if (t.host) {
        if (hiddenUnder(root, t.revealed, false)) add(host);
        continue;
      }
      let els: Element[] = [];
      try {
        els = Array.from(root.querySelectorAll(t.trigger));
      } catch {
        els = [];
      }
      for (const el of els) if (hiddenUnder(el, t.revealed, true)) add(el);
    }
  }
  return out;
}

/** Most shadow hosts whose style sheets are read per page state. */
const MAX_SHADOW_HOSTS = 300;

/**
 * The hover and focus triggers that the open shadow roots' own style sheets reveal content for,
 * at most `max`, as `deepSelector` strings. Needs `ensureProbe(page)` first.
 */
export async function findShadowHoverTriggers(page: Page, max: number): Promise<string[]> {
  const rules = await page.evaluate(readShadowRevealRules, MAX_SHADOW_HOSTS);
  if (!rules.hosts.length) return [];
  const targets = rules.sheets.map((s) => shadowHoverTargets(s));
  if (!targets.some((t) => t.length)) return [];
  return page.evaluate(resolveShadowHoverTriggers, { targets, hosts: rules.hosts, max });
}
