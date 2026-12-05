import { addedLines, changeCounts } from './diff.js';

/**
 * The patch guard (ADR 0023): deterministic checks on a drafted patch, applied before any
 * retest. Repo content is untrusted, so a model may have been steered by a comment in the code;
 * the guard drops patches that do anything an accessibility fix never needs. Retest then decides
 * whether the barrier is gone.
 */
export interface GuardRule {
  id: string;
  /** Tested against each added line. */
  pattern: RegExp;
  reason: string;
}

export const GUARD_RULES: readonly GuardRule[] = [
  {
    id: 'remote-url',
    // `//host.tld` catches http(s)://, protocol-relative URLs and other schemes alike.
    pattern: /\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i,
    reason: 'adds a URL',
  },
  {
    id: 'script-like-element',
    // Lowercase HTML elements only (`<Link>` is a router link), plus framework script components.
    pattern: /<\s*(?:script|Script|iframe|object|embed|link|meta|base)\b/,
    reason: 'adds a script, iframe, object, embed, link, meta or base element',
  },
  {
    id: 'javascript-url',
    pattern: /javascript\s*:|data\s*:\s*text\/html/i,
    reason: 'adds a javascript: or HTML data URL',
  },
  {
    id: 'raw-html',
    pattern:
      /dangerouslySetInnerHTML|\.(?:inner|outer)HTML\b|insertAdjacentHTML|document\.write|v-html\b|\{@html\b/,
    reason: 'injects raw HTML',
  },
  {
    id: 'code-from-string',
    pattern: /\beval\s*\(|\bnew\s+Function\b|\bset(?:Timeout|Interval)\s*\(\s*['"`]/,
    reason: 'runs code from a string',
  },
  {
    id: 'network',
    pattern: /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b|\baxios\b/,
    reason: 'makes a network request',
  },
  {
    id: 'module-load',
    pattern: /^\s*import\b|\bimport\s*\(|\brequire\s*\(|^\s*export\s+(?:\*|\{[^}]*\})\s+from\b/,
    reason: 'adds an import or require',
  },
  {
    id: 'secrets-and-storage',
    pattern: /process\.env|child_process|document\.cookie|localStorage|sessionStorage|indexedDB/,
    reason: 'reads secrets, cookies or storage',
  },
  {
    id: 'silenced-check',
    pattern: /eslint-disable|@ts-(?:ignore|nocheck|expect-error)|istanbul ignore|prettier-ignore/,
    reason: 'silences a lint or type check instead of fixing the code',
  },
  {
    id: 'hidden-semantics',
    pattern:
      /aria-hidden\s*=\s*(?:["']true["']|\{\s*true\s*\})|role\s*=\s*\{?\s*["'](?:presentation|none)["']/,
    reason:
      'hides the element from assistive technology (aria-hidden, role="presentation" or "none"); that silences the check rather than fixing it, so a person must decide',
  },
];

/** Opening tags (`<div`, `<Button`) in a text: a fix may change elements, never remove them. */
const openingTags = (text: string) => (text.match(/<[A-Za-z][\w.:-]*/g) ?? []).length;

export interface GuardResult {
  ok: boolean;
  /** Why the patch was dropped (empty when ok). */
  reasons: string[];
  added: number;
  removed: number;
}

/** Checks a patch (the whole file before and after). */
export function checkPatch(
  before: string,
  after: string,
  options: { maxChangedLines: number },
): GuardResult {
  const { added, removed } = changeCounts(before, after);
  const reasons: string[] = [];
  if (added + removed > options.maxChangedLines)
    reasons.push(
      `changes ${added + removed} lines; the limit is ${options.maxChangedLines} (fix.maxChangedLines)`,
    );
  const lines = addedLines(before, after);
  for (const rule of GUARD_RULES)
    if (lines.some((l) => rule.pattern.test(l))) reasons.push(rule.reason);
  if (openingTags(after) < openingTags(before)) reasons.push('removes an element');
  return { ok: reasons.length === 0, reasons, added, removed };
}
