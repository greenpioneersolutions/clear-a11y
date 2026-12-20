import type { Evidence, Finding, SourceLocation, Target } from './finding.js';
import { stableHash } from './hash.js';

/**
 * Instance keys (#177): one key for "the same problem" repeated across pages, states, viewports
 * and component instances, so a reviewer can judge a broken header button once instead of on
 * every page, and a ticket can list every place it appears.
 *
 * The key is the rule id plus a signature of the target, computed from fields every Finding
 * already has. It is not stored on the Finding, so the Finding schema does not change.
 *
 * The signature uses the best evidence available, in this order:
 * 1. `source`: the file, line and column the element was written at (repo scans and source
 *    mapping). A shared component maps to one place, whatever page it renders on. The html
 *    signature is added when present, because source mapping can name an ancestor's location
 *    (the nearest element that carries a source attribute), and two different elements inside
 *    one component must not share a key.
 * 2. `html`: the element's subtree from `evidence.html`, with text and ids removed and only the
 *    values of `class`, `role` and `type` kept (other attributes keep their names only).
 * 3. `selector`: the normalized CSS selector, used when there is no source location and the html
 *    is missing or says too little (an element with no class, role, type or children).
 *
 * The target's role is part of every signature. When in doubt the key splits rather than merges:
 * a split costs a reviewer one more question, a wrong merge would apply one verdict to a
 * different problem.
 */

/** Bumped when the signature rules change, so keys from different versions never collide. */
export const INSTANCE_KEY_VERSION = 1 as const;

export const INSTANCE_KEY_BASES = ['source', 'html', 'selector'] as const;
/** Which evidence decided the key: a source location, the element's html, or its selector. */
export type InstanceKeyBasis = (typeof INSTANCE_KEY_BASES)[number];

/** The parts of a Finding the key reads. A full `Finding` fits. */
export interface InstanceKeyInput {
  ruleId: Finding['ruleId'];
  target: Pick<Target, 'selector' | 'role'>;
  evidence?: Pick<Evidence, 'html'>;
  source?: Pick<SourceLocation, 'file' | 'line' | 'column'>;
}

export interface InstanceKey {
  /** Stable hash of the version, rule id, basis and signature. */
  key: string;
  ruleId: string;
  basis: InstanceKeyBasis;
  /** The readable text the key is a hash of (without the rule id), for debugging and display. */
  signature: string;
}

/** A source path in one spelling: forward slashes, no leading `./`, no doubled slashes. */
export function normalizeSourceFile(file: string): string {
  return file
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^(\.\/)+/, '');
}

/**
 * Replaces `:nth-child(3)`, `:nth-last-of-type(2n+1)` and the like with `:nth-child(*)`. Each
 * match runs from the pseudo-class to the next `)`; one without a `)` after it is left as written.
 * Hand-scanned rather than one regex with `[^)]*\)`, which takes quadratic time on a long run of
 * unclosed `:nth-child(` (selectors can echo untrusted page markup).
 */
function wildcardPositional(selector: string): string {
  const start = /:(nth-(?:last-)?(?:child|of-type))\(/gi;
  let out = '';
  let from = 0;
  for (let m = start.exec(selector); m; m = start.exec(selector)) {
    const close = selector.indexOf(')', start.lastIndex);
    if (close < 0) break;
    out += `${selector.slice(from, m.index)}:${(m[1] as string).toLowerCase()}(*)`;
    from = close + 1;
    start.lastIndex = from;
  }
  return out + selector.slice(from);
}

/**
 * A CSS selector in one spelling: single spaces, ` > `, ` + `, ` ~ ` and ` >>> ` (the shadow-root
 * separator) around combinators, `, ` between selectors, and positional indexes such as
 * `:nth-child(3)` replaced with `:nth-child(*)`, so the same element at another position in a
 * list matches. Brackets, parentheses and quoted strings are kept as written. Ids and classes are
 * kept: they are often all that tells two elements apart.
 */
export function normalizeSelector(selector: string): string {
  const s = selector.trim();
  let out = '';
  let depth = 0;
  let quote = '';
  let pendingSpace = false;
  const emit = (text: string) => {
    if (pendingSpace && out && !out.endsWith(' ')) out += ' ';
    pendingSpace = false;
    out += text;
  };
  const separator = (sep: string) => {
    pendingSpace = false;
    out = out.trimEnd();
    out += out ? sep : sep.trimStart();
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i] as string;
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < s.length) out += s[++i];
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      emit(ch);
      quote = ch;
      continue;
    }
    if (ch === '\\' && i + 1 < s.length) {
      emit(ch + s[++i]);
      continue;
    }
    if (ch === '[' || ch === '(') depth++;
    else if ((ch === ']' || ch === ')') && depth > 0) depth--;
    else if (depth === 0) {
      if (/\s/.test(ch)) {
        pendingSpace = true;
        continue;
      }
      if (ch === '>' && s.startsWith('>>>', i)) {
        separator(' >>> ');
        i += 2;
        continue;
      }
      if (ch === '>' || ch === '+' || ch === '~') {
        separator(` ${ch} `);
        continue;
      }
      if (ch === ',') {
        separator(', ');
        continue;
      }
    }
    emit(ch);
  }
  return wildcardPositional(out.trim());
}

/** Elements that never have children. */
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/** Attributes whose values describe what an element is, rather than its content. */
const KEPT_VALUES = new Set(['role', 'type']);

interface HtmlNode {
  label: string;
  /** True when the label carries a class, role or type, not just a tag and attribute names. */
  telling: boolean;
  children: HtmlNode[];
}

const TAG = /<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"?|'[^']*'?)*)(?:>|$)/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|([^\s>]+)))?/g;

function nodeOf(tag: string, attrs: string): HtmlNode {
  const classes = new Set<string>();
  const named = new Map<string, string | undefined>();
  for (const m of attrs.matchAll(ATTR)) {
    const name = (m[1] as string).toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    if (name === 'id') continue;
    if (name === 'class') {
      for (const token of value.split(/\s+/)) if (token) classes.add(token);
      continue;
    }
    const kept = value.trim().toLowerCase().split(/\s+/)[0];
    named.set(name, KEPT_VALUES.has(name) && kept ? kept : undefined);
  }
  const cls = [...classes].sort().map((c) => `.${c}`);
  const attrList = [...named.keys()]
    .sort()
    .map((n) => (named.get(n) ? `[${n}=${named.get(n)}]` : `[${n}]`));
  return {
    label: `${tag}${cls.join('')}${attrList.join('')}`,
    telling: classes.size > 0 || [...named.values()].some((v) => v !== undefined),
    children: [],
  };
}

function serialize(node: HtmlNode): string {
  const kids: string[] = [];
  for (const child of node.children) {
    const s = serialize(child);
    if (kids[kids.length - 1] !== s) kids.push(s);
  }
  return kids.length ? `${node.label}(${kids.join(',')})` : node.label;
}

const RAW_TEXT_END: Record<string, RegExp> = {
  script: /<\/script\s*>/gi,
  style: /<\/style\s*>/gi,
  textarea: /<\/textarea\s*>/gi,
};

/**
 * Empties `script`, `style` and `textarea` elements, keeping their start and end tags. The
 * contents run to the matching end tag, or to the end of a truncated snippet. A start tag with no
 * `>` after it is left as written. Hand-scanned rather than one regex with `[^>]*>`, which takes
 * quadratic time on a long run of unclosed `<script` (page markup is untrusted).
 */
function emptyRawText(html: string): string {
  const open = /<(script|style|textarea)\b/gi;
  let out = '';
  let from = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const gt = html.indexOf('>', open.lastIndex);
    if (gt < 0) break;
    const close = RAW_TEXT_END[(m[1] as string).toLowerCase()] as RegExp;
    close.lastIndex = gt + 1;
    const end = close.exec(html);
    out += html.slice(from, gt + 1) + (end ? end[0] : '');
    from = end ? close.lastIndex : html.length;
    open.lastIndex = from;
  }
  return out + html.slice(from);
}

function parseHtml(html: string): HtmlNode[] {
  const cleaned = emptyRawText(
    html.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<!\w[^>]*>?/g, ''),
  );
  const roots: HtmlNode[] = [];
  const stack: { tag: string; node: HtmlNode }[] = [];
  for (const m of cleaned.matchAll(TAG)) {
    const closing = m[1] === '/';
    const tag = (m[2] as string).toLowerCase();
    let attrs = m[3] ?? '';
    if (closing) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at >= 0) stack.length = at;
      continue;
    }
    const selfClosing = /\/\s*$/.test(attrs);
    if (selfClosing) attrs = attrs.replace(/\/\s*$/, '');
    const node = nodeOf(tag, attrs);
    const parent = stack[stack.length - 1];
    (parent ? parent.node.children : roots).push(node);
    if (!selfClosing && !VOID.has(tag)) stack.push({ tag, node });
  }
  return roots;
}

/**
 * The structure of an html snippet without its content: tag names, sorted class names, sorted
 * attribute names (with values only for `role` and `type`), and children in order, with a run of
 * identical siblings counted once (a list of 3 items matches a list of 30). Text, ids, comments
 * and the contents of `script`, `style` and `textarea` are dropped. Truncated snippets (engines
 * cut long ones with `…`) are read up to the cut. `undefined` when the snippet has no element.
 *
 * `<a id="x" class="btn" href="/a">Go</a>` gives `a.btn[href]`.
 */
export function htmlSignature(html: string): string | undefined {
  return htmlInfo(html)?.signature;
}

/**
 * The html signature, and whether it is weak: one element with no class, role, type or children
 * (such as `<a href="/about">About</a>`), which says too little to tell components apart.
 */
function htmlInfo(html: string): { signature: string; weak: boolean } | undefined {
  const roots = parseHtml(html);
  const [only] = roots;
  if (!only) return undefined;
  return {
    signature: roots.map(serialize).join(','),
    weak: roots.length === 1 && !only.telling && only.children.length === 0,
  };
}

/**
 * The instance key of a finding: the same value for the same problem in the same component,
 * whatever page, state or viewport it was found on. See the top of this file for the rules.
 */
export function instanceKeyOf(f: InstanceKeyInput): InstanceKey {
  const parts: string[] = [];
  let basis: InstanceKeyBasis;
  const info = htmlInfo(f.evidence?.html ?? '');
  const html = info ? `html:${info.signature}` : undefined;
  if (f.source) {
    basis = 'source';
    const col = f.source.column ? `:${f.source.column}` : '';
    parts.push(`src:${normalizeSourceFile(f.source.file)}:${f.source.line}${col}`);
    if (html) parts.push(html);
  } else if (html && !info?.weak) {
    basis = 'html';
    parts.push(html);
  } else {
    basis = 'selector';
    if (html) parts.push(html);
    parts.push(`sel:${normalizeSelector(f.target.selector)}`);
  }
  const role = f.target.role?.trim().toLowerCase();
  if (role) parts.push(`role:${role}`);
  const signature = parts.join(' | ');
  return {
    key: stableHash([`ik${INSTANCE_KEY_VERSION}`, f.ruleId, basis, signature].join('\u0000')),
    ruleId: f.ruleId,
    basis,
    signature,
  };
}

/** Just the key of `instanceKeyOf`. */
export function instanceKey(f: InstanceKeyInput): string {
  return instanceKeyOf(f).key;
}

/** Findings that share an instance key: one problem, possibly on many pages. */
export interface InstanceGroup<
  F extends InstanceKeyInput & Pick<Finding, 'page'> = Finding,
> extends InstanceKey {
  /** The findings, in the order given. The first is the group's representative. */
  findings: F[];
  /** Distinct page URLs of the findings, in first-seen order. */
  pages: string[];
}

/**
 * Groups findings by instance key, in the order each key is first seen. Pure: it neither
 * changes nor drops a finding, so per-finding verdicts and reports stay as they are.
 */
export function groupByInstance<F extends InstanceKeyInput & Pick<Finding, 'page'> = Finding>(
  findings: readonly F[],
): InstanceGroup<F>[] {
  const groups = new Map<string, InstanceGroup<F>>();
  for (const f of findings) {
    const ik = instanceKeyOf(f);
    let group = groups.get(ik.key);
    if (!group) {
      group = { ...ik, findings: [], pages: [] };
      groups.set(ik.key, group);
    }
    group.findings.push(f);
    if (!group.pages.includes(f.page.url)) group.pages.push(f.page.url);
  }
  return [...groups.values()];
}
