import { splitSelectorList } from '@clear-a11y/browser';

/**
 * Tooltips drawn only with CSS generated content (#193): a `:hover` rule that shows the
 * `::before` or `::after` of an element, usually with `content: attr(data-tip)`. Generated content
 * isn't an element, so the real-pointer probe (`checkHoverOnlyContent`) can't see it appear. This
 * module reads the stylesheets instead (CSSOM): it never hovers. The pure parts are here and
 * unit-tested; the page functions are at the end.
 */

/** A readable style rule that reveals a pseudo-element under `:hover` (`readPseudoHoverRules`). */
export interface PseudoHoverRule {
  selectorText: string;
  /** The rule's own `content` declaration, `''` when it doesn't set one. */
  content: string;
}

/** Where the element that is hovered sits relative to the element whose pseudo-element shows. */
export type PseudoRelation =
  /** `.tip:hover::after`: the same element. */
  | 'self'
  /** `.card:hover .tip::after`: an ancestor. */
  | 'ancestor'
  /** `.icon:hover + .tip::after`: an earlier sibling (or something inside one). */
  | 'sibling';

/** One `:hover` selector that shows generated content, split into its parts. */
export interface PseudoHoverTarget {
  /** The hover selector as written, for evidence. */
  selector: string;
  /** What is hovered, with hover and focus pseudo-classes removed: `.tip`, `.card`. */
  trigger: string;
  /** What owns the pseudo-element, pseudo-classes and pseudo-element removed: `.card .tip`. */
  owner: string;
  relation: PseudoRelation;
  pseudo: 'before' | 'after';
  /** The hover rule's own `content`, `''` when it relies on another rule's. */
  content: string;
  /** Identifies the target: copies of one rule share it. */
  key: string;
}

/** The computed style of a pseudo-element that decides whether it shows. */
export interface PseudoStyle {
  content: string;
  display: string;
  visibility: string;
  opacity: string;
  transform: string;
}

/** Most hover selectors kept from the stylesheets. */
export const MAX_PSEUDO_TARGETS = 200;

interface Compound {
  /** The combinator before it: `''` for the first, `' '`, `'>'`, `'+'` or `'~'`. */
  combinator: string;
  text: string;
}

/**
 * Splits a complex selector into compounds at its top-level combinators (not inside `(...)`,
 * `[...]`, quotes or after a backslash). Pure.
 */
export function splitCompounds(selector: string): Compound[] {
  const out: Compound[] = [];
  let cur = '';
  let comb = '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  const flush = () => {
    if (!cur) return;
    out.push({ combinator: out.length ? comb || ' ' : '', text: cur });
    cur = '';
    comb = '';
  };
  for (const ch of selector.slice(0, 1000)) {
    if (escaped) {
      cur += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      cur += ch;
      escaped = true;
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === '>' || ch === '+' || ch === '~')) {
      flush();
      comb = ch;
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return out;
}

const HOVER = 'hover';
const FOCUS = new Set(['focus', 'focus-visible', 'focus-within']);

/**
 * Removes the top-level `:hover` and focus pseudo-classes of one compound, and a trailing
 * `::before`/`::after` (or the old one-colon form). Reports what it removed, and whether `:hover`
 * or a focus pseudo-class appeared inside parentheses (`:is(:hover, :focus)`, `:not(:hover)`),
 * which this check leaves alone. Pure.
 */
export function stripCompound(text: string): {
  rest: string;
  hover: boolean;
  focus: boolean;
  nested: boolean;
  pseudo: 'before' | 'after' | null;
} {
  let rest = '';
  let hover = false;
  let focus = false;
  let nested = false;
  let pseudo: 'before' | 'after' | null = null;
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === '\\') {
      rest += text.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ':') {
      const two = text.charAt(i + 1) === ':';
      let j = i + (two ? 2 : 1);
      while (j < text.length && /[\w-]/.test(text.charAt(j))) j++;
      const name = text.slice(i + (two ? 2 : 1), j).toLowerCase();
      if (depth > 0) {
        if (name === HOVER || FOCUS.has(name)) nested = true;
      } else if (name === HOVER) {
        hover = true;
        i = j;
        continue;
      } else if (FOCUS.has(name)) {
        focus = true;
        i = j;
        continue;
      } else if ((name === 'before' || name === 'after') && j === text.length) {
        pseudo = name;
        i = j;
        continue;
      }
      rest += text.slice(i, j);
      i = j;
      continue;
    }
    rest += ch;
    i++;
  }
  return { rest, hover, focus, nested, pseudo };
}

/**
 * Parses one selector of a rule that may show generated content on hover:
 * `.tip:hover::after` gives `{ trigger: '.tip', owner: '.tip', relation: 'self' }`, and
 * `.card:hover .tip::before` gives `{ trigger: '.card', owner: '.card .tip', relation: 'ancestor' }`.
 * Undefined when the selector doesn't end in `::before`/`::after`, has no top-level `:hover`, also
 * names a focus pseudo-class (the author handled focus in the same selector), nests `:hover` in
 * parentheses, uses nesting (`&`) or would match any element (`:hover::after`). Pure.
 */
export function parsePseudoHoverSelector(
  selector: string,
  content = '',
): PseudoHoverTarget | undefined {
  if (selector.includes('&')) return undefined;
  const parts = splitCompounds(selector.trim());
  if (!parts.length) return undefined;
  const stripped = parts.map((p) => stripCompound(p.text));
  const lastIndex = parts.length - 1;
  const pseudo = stripped[lastIndex]?.pseudo;
  if (!pseudo) return undefined;
  if (stripped.some((s, i) => s.nested || s.focus || (i < lastIndex && s.pseudo))) return undefined;
  let k = -1;
  stripped.forEach((s, i) => {
    if (s.hover) k = i;
  });
  if (k < 0) return undefined;
  const join = (end: number) =>
    parts
      .slice(0, end + 1)
      .map(
        (p, i) =>
          `${i ? (p.combinator === ' ' ? ' ' : ` ${p.combinator} `) : ''}${stripped[i]?.rest || '*'}`,
      )
      .join('');
  const trigger = join(k);
  const owner = join(lastIndex);
  // A bare `*` (or `:hover::after`) matches every element: too broad to be a tooltip.
  if (trigger === '*' || owner.endsWith('*')) return undefined;
  const after = parts.slice(k + 1).map((p) => p.combinator);
  const relation: PseudoRelation =
    k === lastIndex ? 'self' : after.some((c) => c === '+' || c === '~') ? 'sibling' : 'ancestor';
  return {
    selector: selector.trim(),
    trigger,
    owner,
    relation,
    pseudo,
    content: content.trim(),
    key: `${trigger}\u0000${owner}\u0000${pseudo}`,
  };
}

/** The hover targets of a list of rules, without duplicates, at most `MAX_PSEUDO_TARGETS`. Pure. */
export function pseudoHoverTargets(rules: readonly PseudoHoverRule[]): PseudoHoverTarget[] {
  const byKey = new Map<string, PseudoHoverTarget>();
  for (const rule of rules) {
    for (const sel of splitSelectorList(rule.selectorText)) {
      const t = parsePseudoHoverSelector(sel, rule.content);
      if (!t) continue;
      const prev = byKey.get(t.key);
      // Two rules for the same selector: keep the one that sets the text.
      if (prev) {
        if (!prev.content && t.content) prev.content = t.content;
        continue;
      }
      if (byKey.size >= MAX_PSEUDO_TARGETS) continue;
      byKey.set(t.key, t);
    }
  }
  return [...byKey.values()];
}

const isHex = (ch: string) => /^[0-9a-fA-F]$/.test(ch);

/**
 * The text a CSS `content` value draws: quoted strings (with CSS escapes) and `attr(name)`
 * (read with `attr`, or its quoted fallback), in order. Counters, `url()`, quote keywords and
 * anything after `/` (the alternative text) are left out; `none` and `normal` draw nothing. Reads
 * at most 2000 characters, one pass, no regular expressions over the value. Pure.
 */
export function cssContentText(value: string, attr: (name: string) => string | undefined): string {
  const v = value.slice(0, 2000);
  let out = '';
  let i = 0;
  const readString = (q: string): string => {
    let s = '';
    i++;
    while (i < v.length) {
      const ch = v.charAt(i);
      if (ch === q) {
        i++;
        return s;
      }
      if (ch === '\\') {
        let j = i + 1;
        let hex = '';
        while (j < v.length && hex.length < 6 && isHex(v.charAt(j))) hex += v.charAt(j++);
        if (hex) {
          const code = parseInt(hex, 16);
          s += code === 0xa ? ' ' : String.fromCodePoint(code > 0x10ffff ? 0xfffd : code);
          if (/\s/.test(v.charAt(j))) j++;
          i = j;
        } else {
          if (v.charAt(j) !== '\n') s += v.charAt(j);
          i = j + 1;
        }
        continue;
      }
      s += ch;
      i++;
    }
    return s;
  };
  while (i < v.length) {
    const ch = v.charAt(i);
    if (ch === '"' || ch === "'") {
      out += readString(ch);
      continue;
    }
    if (ch === '/') break;
    if (/[a-zA-Z_-]/.test(ch)) {
      let j = i;
      while (j < v.length && /[\w-]/.test(v.charAt(j))) j++;
      const name = v.slice(i, j).toLowerCase();
      i = j;
      if (v.charAt(i) !== '(') continue;
      // Arguments up to the matching `)`, quotes respected.
      i++;
      const args: string[] = [];
      let cur = '';
      let depth = 0;
      while (i < v.length) {
        const c = v.charAt(i);
        if (c === '"' || c === "'") {
          cur += `\u0000${readString(c)}`;
          continue;
        }
        if (c === '(') depth++;
        if (c === ')') {
          if (depth === 0) {
            i++;
            break;
          }
          depth--;
        }
        if (c === ',' && depth === 0) {
          args.push(cur);
          cur = '';
        } else cur += c;
        i++;
      }
      args.push(cur);
      if (name === 'attr') {
        const attrName = (args[0] ?? '').trim().split(/\s/)[0] ?? '';
        const fallback = args[1]?.includes('\u0000') ? args[1].split('\u0000')[1] : undefined;
        out += (attrName && attr(attrName)) ?? fallback ?? '';
      }
      continue;
    }
    i++;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Numbers of a computed `matrix(...)` transform; empty for anything else. Pure. */
function matrixValues(transform: string): number[] {
  const t = transform.trim().slice(0, 200);
  if (!t.startsWith('matrix(') || !t.endsWith(')')) return [];
  return t
    .slice(7, -1)
    .split(',')
    .map((n) => Number(n.trim()));
}

/**
 * True when a pseudo-element with this computed style draws nothing a person can read: no content,
 * `display: none`, `visibility: hidden`, `opacity: 0`, or a transform that scales it to nothing.
 * Pure.
 */
export function isPseudoHidden(s: PseudoStyle): boolean {
  const content = s.content.trim();
  if (!content || content === 'none' || content === 'normal') return true;
  if (s.display === 'none') return true;
  if (s.visibility === 'hidden' || s.visibility === 'collapse') return true;
  if (Number.parseFloat(s.opacity) === 0) return true;
  const m = matrixValues(s.transform);
  if (m.length === 6 && ((m[0] === 0 && m[1] === 0) || (m[2] === 0 && m[3] === 0))) return true;
  return false;
}

/** Looks attributes up in the `[name, value]` pairs read from the page. Pure. */
export function attrLookup(
  attrs: readonly [string, string][],
): (name: string) => string | undefined {
  const map = new Map(attrs.map(([n, v]) => [n.toLowerCase(), v]));
  return (name) => map.get(name.toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Page functions (self-contained: they run in the page through `page.evaluate`).

/**
 * Runs in the page. The readable style rules, at any depth (`@media`, `@supports`, `@layer`),
 * whose selector names `:hover` and a `::before`/`::after` and that set a property that can show
 * it (`content`, `display`, `visibility`, `opacity`, `transform`). Cross-origin stylesheets can't
 * be read and are skipped. At most 500 rules.
 */
export function readPseudoHoverRules(): PseudoHoverRule[] {
  const out: PseudoHoverRule[] = [];
  const hover = /:hover(?![\w-])/i;
  const pseudo = /::?(?:before|after)(?![\w-])/i;
  const reveals = (s: CSSStyleDeclaration): boolean => {
    const content = s.getPropertyValue('content').trim();
    const display = s.getPropertyValue('display').trim();
    const visibility = s.getPropertyValue('visibility').trim();
    const opacity = s.getPropertyValue('opacity').trim();
    return (
      (!!content && content !== 'none' && content !== 'normal') ||
      (!!display && display !== 'none') ||
      visibility === 'visible' ||
      (!!opacity && Number.parseFloat(opacity) > 0) ||
      !!s.getPropertyValue('transform').trim()
    );
  };
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (out.length >= 500) return;
      if (rule instanceof CSSStyleRule) {
        const text = rule.selectorText;
        if (hover.test(text) && pseudo.test(text) && reveals(rule.style))
          out.push({
            selectorText: text.slice(0, 2000),
            content: rule.style.getPropertyValue('content').slice(0, 500),
          });
      }
      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules)
        visit((rule as CSSGroupingRule).cssRules);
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

/** An element whose pseudo-element a hover rule shows (`resolvePseudoTooltips`). */
export interface PseudoCandidate {
  key: string;
  /** `__clearA11y.selector` of the element that is hovered. */
  trigger: string;
  /** `__clearA11y.selector` of the element that owns the pseudo-element. */
  owner: string;
  pseudo: 'before' | 'after';
  /** Short visible text or `aria-label` of the trigger, for messages. */
  name: string;
  /** Visible text of the trigger and the owner (at most 600 characters). */
  ownText: string;
  /** The pseudo-element's computed style at rest. */
  rest: PseudoStyle;
  /** The owner's attributes, for `attr()`. */
  attrs: [string, string][];
}

/**
 * Runs in the page (needs `ensureHelpers`). For each target, the visible elements its trigger
 * selector matches and, related to each the way the selector says, the visible elements owning the
 * pseudo-element: at most `perTarget` per target and `max` in all, in document order.
 */
export function resolvePseudoTooltips(args: {
  targets: Pick<PseudoHoverTarget, 'key' | 'trigger' | 'owner' | 'relation' | 'pseudo'>[];
  perTarget: number;
  max: number;
}): PseudoCandidate[] {
  const h = window.__clearA11y;
  const out: PseudoCandidate[] = [];
  if (!h || !document.body) return out;
  const all = (sel: string): Element[] => {
    try {
      return Array.from(document.body.querySelectorAll(sel)).slice(0, 300);
    } catch {
      return [];
    }
  };
  const nameOf = (el: Element): string =>
    (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  for (const t of args.targets) {
    if (out.length >= args.max) break;
    const triggers = all(t.trigger).filter((el) => h.isVisible(el));
    if (!triggers.length) continue;
    const owners = t.relation === 'self' ? [] : all(t.owner);
    let n = 0;
    for (const trig of triggers) {
      if (n >= args.perTarget || out.length >= args.max) break;
      const related =
        t.relation === 'self'
          ? [trig]
          : owners.filter((o) =>
              t.relation === 'ancestor'
                ? o !== trig && trig.contains(o)
                : !!trig.parentElement &&
                  o !== trig.parentElement &&
                  trig.parentElement.contains(o) &&
                  !trig.contains(o),
            );
      for (const o of related) {
        if (n >= args.perTarget || out.length >= args.max) break;
        if (!h.isVisible(o)) continue;
        const cs = getComputedStyle(o, `::${t.pseudo}`);
        out.push({
          key: t.key,
          trigger: h.selector(trig),
          owner: h.selector(o),
          pseudo: t.pseudo,
          name: nameOf(trig),
          ownText:
            `${(trig as HTMLElement).innerText ?? ''} ${o === trig ? '' : ((o as HTMLElement).innerText ?? '')}`.slice(
              0,
              600,
            ),
          rest: {
            content: cs.content.slice(0, 2000),
            display: cs.display,
            visibility: cs.visibility,
            opacity: cs.opacity,
            transform: cs.transform.slice(0, 200),
          },
          attrs: o
            .getAttributeNames()
            .slice(0, 40)
            .map((a) => [a, (o.getAttribute(a) ?? '').slice(0, 500)]),
        });
        n++;
      }
    }
  }
  return out;
}

/** Runs in the page: the computed style of `selector`'s pseudo-element now (null when gone). */
export function readPseudoStyle(args: {
  selector: string;
  pseudo: 'before' | 'after';
}): PseudoStyle | null {
  const el = window.__clearA11y?.query(args.selector);
  if (!el) return null;
  const cs = getComputedStyle(el, `::${args.pseudo}`);
  return {
    content: cs.content.slice(0, 2000),
    display: cs.display,
    visibility: cs.visibility,
    opacity: cs.opacity,
    transform: cs.transform.slice(0, 200),
  };
}
