import { TIERS, type Tier } from '@clear-a11y/core';

/**
 * The Atlas search language (RFC 0003, delivery step 5). A query is free text plus filter tokens:
 *
 * - `tier:violation` (`violation`, `likely`, `needs-review`)
 * - `wcag:1.4.3`
 * - `rule:keyboard/focus-order-backward` (exact), `rule:keyboard/` or `rule:keyboard*` (prefix)
 * - `status:open` (`open`, `fixed`, `not-rechecked`, `never-scanned`)
 * - `scanned:>90d` (last scanned more than 90 days ago), `scanned:<7d` (within the last 7 days)
 * - `site:example.com` (a host) or `site:https://example.com` (an origin)
 * - `client:<actor id or display name>`
 *
 * Keys are case-insensitive, and a value may be quoted (`client:"Swift Heron"`). A key may repeat:
 * its values OR together, and different keys AND together. Anything else is free text;
 * `"quoted phrases"` are one term. A known key with an invalid value is searched as text, with a
 * warning. The parser is a hand-written linear scan (no regex on the input), and it reads at most
 * `MAX_QUERY_LENGTH` characters and `MAX_QUERY_TOKENS` tokens.
 */

export const MAX_QUERY_LENGTH = 1000;
export const MAX_QUERY_TOKENS = 50;
/** The largest `scanned:` age, in days (100 years). */
export const MAX_SCANNED_DAYS = 36_500;
/** The longest `client:` value. */
const MAX_CLIENT_LENGTH = 200;

export const SEARCH_STATUSES = ['open', 'fixed', 'not-rechecked', 'never-scanned'] as const;
export type SearchStatus = (typeof SEARCH_STATUSES)[number];

/** `scanned:>90d` is `{ op: '>', days: 90 }`: last scanned more than 90 days ago. */
export interface ScannedFilter {
  op: '>' | '<';
  days: number;
}

export interface ParsedQuery {
  tiers: Tier[];
  /** Success criteria, `1.4.3`. */
  wcag: string[];
  /** Exact rule ids, or prefixes: a value ending in `/` or `*` (the `*` is kept). Lowercase. */
  rules: string[];
  statuses: SearchStatus[];
  scanned: ScannedFilter[];
  /** Hosts (`example.com`) or origins (`https://example.com`), lowercase. */
  sites: string[];
  /** Actor ids or display names. */
  clients: string[];
  /** Free-text terms, each a word or a quoted phrase. */
  text: string[];
  /** What the parser ignored or read as text, in plain words. */
  warnings: string[];
}

interface RawToken {
  key?: string;
  value: string;
}

const isSpace = (c: string): boolean => c.trim() === '';

/** Splits `text` into tokens, by hand. Returns the tokens and whether a quote was left open. */
function tokenize(text: string): { tokens: RawToken[]; capped: boolean; unclosed: boolean } {
  const tokens: RawToken[] = [];
  const n = text.length;
  let capped = false;
  let unclosed = false;
  /** Reads a quoted run that starts at `open` (the `"`); returns its text and the next index. */
  const quoted = (open: number): [string, number] => {
    const close = text.indexOf('"', open + 1);
    if (close === -1) {
      unclosed = true;
      return [text.slice(open + 1), n];
    }
    return [text.slice(open + 1, close), close + 1];
  };
  /** Index of the next whitespace or `"` at or after `from`. */
  const wordEnd = (from: number): number => {
    let k = from;
    while (k < n && !isSpace(text.charAt(k)) && text.charAt(k) !== '"') k++;
    return k;
  };
  let i = 0;
  while (i < n) {
    while (i < n && isSpace(text.charAt(i))) i++;
    if (i >= n) break;
    if (tokens.length >= MAX_QUERY_TOKENS) {
      capped = true;
      break;
    }
    if (text.charAt(i) === '"') {
      const [value, next] = quoted(i);
      tokens.push({ value });
      i = next;
      continue;
    }
    let j = i;
    while (j < n && !isSpace(text.charAt(j)) && text.charAt(j) !== '"' && text.charAt(j) !== ':')
      j++;
    if (j < n && j > i && text.charAt(j) === ':') {
      const key = text.slice(i, j);
      if (text.charAt(j + 1) === '"') {
        const [value, next] = quoted(j + 1);
        tokens.push({ key, value });
        i = next;
      } else {
        const end = wordEnd(j + 1);
        tokens.push({ key, value: text.slice(j + 1, end) });
        i = end;
      }
      continue;
    }
    // A word with no key. One that starts with `:` runs to the next space or quote.
    const end = j === i ? wordEnd(i) : j;
    tokens.push({ value: text.slice(i, end) });
    i = end;
  }
  return { tokens, capped, unclosed };
}

const isDigits = (s: string): boolean => {
  if (s.length === 0) return false;
  for (const c of s) if (c < '0' || c > '9') return false;
  return true;
};

/** `1.4.3` (each part 1 to 3 digits), without leading zeros; undefined when invalid. */
function parseWcag(value: string): string | undefined {
  const parts = value.split('.');
  if (parts.length !== 3) return undefined;
  if (!parts.every((p) => p.length <= 3 && isDigits(p))) return undefined;
  return parts.map((p) => String(Number(p))).join('.');
}

/** A rule id or prefix, lowercase, with `/*` shortened to `/`; undefined when invalid. */
function parseRule(value: string): string | undefined {
  const lower = value.toLowerCase();
  if (lower.length === 0 || lower.length > 200) return undefined;
  for (let k = 0; k < lower.length; k++) {
    const c = lower.charAt(k);
    if (isSpace(c)) return undefined;
    if (c === '*' && k !== lower.length - 1) return undefined;
  }
  if (lower === '*' || lower === '/' || lower === '/*') return undefined;
  return lower.endsWith('/*') ? lower.slice(0, -1) : lower;
}

/** `>90d` or `<7d`; undefined when invalid. */
function parseScanned(value: string): ScannedFilter | undefined {
  const lower = value.toLowerCase();
  const op = lower.charAt(0);
  if ((op !== '>' && op !== '<') || !lower.endsWith('d')) return undefined;
  const digits = lower.slice(1, -1);
  if (!isDigits(digits) || digits.length > 5) return undefined;
  const days = Number(digits);
  if (days < 1 || days > MAX_SCANNED_DAYS) return undefined;
  return { op, days };
}

/** A host (`example.com`) or an http(s) origin, lowercase; undefined when invalid. */
function parseSite(value: string): string | undefined {
  const lower = value.toLowerCase();
  if (lower.length === 0 || lower.length > 300) return undefined;
  for (const c of lower) if (isSpace(c)) return undefined;
  if (lower.includes('://')) {
    try {
      const u = new URL(lower);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
      if (u.pathname !== '/' || u.search !== '' || u.hash !== '' || u.username !== '')
        return undefined;
      return u.origin;
    } catch {
      return undefined;
    }
  }
  try {
    const u = new URL(`https://${lower}`);
    return u.host === lower ? lower : undefined;
  } catch {
    return undefined;
  }
}

const addUnique = <T>(list: T[], value: T, same: (a: T, b: T) => boolean = (a, b) => a === b) => {
  if (!list.some((v) => same(v, value))) list.push(value);
};

const listOf = (values: readonly string[]): string => {
  if (values.length <= 1) return values.join('');
  return `${values.slice(0, -1).join(', ')} or ${values.at(-1) as string}`;
};

const HINTS: Record<string, string> = {
  tier: `tier must be ${listOf(TIERS)}`,
  wcag: 'wcag must be a success criterion such as 1.4.3',
  rule: 'rule must be a rule id such as keyboard/focus-order-backward, or a prefix ending in / or *',
  status: `status must be ${listOf(SEARCH_STATUSES)}`,
  scanned: `scanned must be >Nd or <Nd, with N from 1 to ${MAX_SCANNED_DAYS} days`,
  site: 'site must be a host such as example.com or an origin such as https://example.com',
  client: `client must be an actor id or display name of 1 to ${MAX_CLIENT_LENGTH} characters`,
};

/** Parses a search query (see the module comment). Never throws. */
export function parseQuery(text: string): ParsedQuery {
  const parsed: ParsedQuery = {
    tiers: [],
    wcag: [],
    rules: [],
    statuses: [],
    scanned: [],
    sites: [],
    clients: [],
    text: [],
    warnings: [],
  };
  let input = typeof text === 'string' ? text : '';
  if (input.length > MAX_QUERY_LENGTH) {
    input = input.slice(0, MAX_QUERY_LENGTH);
    parsed.warnings.push(
      `The query is longer than ${MAX_QUERY_LENGTH} characters; the rest was ignored.`,
    );
  }
  const { tokens, capped, unclosed } = tokenize(input);
  if (unclosed)
    parsed.warnings.push('A quote was not closed; it now ends at the end of the query.');
  if (capped) {
    parsed.warnings.push(
      `The query has more than ${MAX_QUERY_TOKENS} terms; the rest were ignored.`,
    );
  }

  const addText = (term: string) => {
    const t = term.trim();
    if (t !== '') addUnique(parsed.text, t);
  };
  for (const token of tokens) {
    if (token.key === undefined) {
      addText(token.value);
      continue;
    }
    const key = token.key.toLowerCase();
    const value = token.value.trim();
    const lower = value.toLowerCase();
    let ok = true;
    switch (key) {
      case 'tier':
        if ((TIERS as readonly string[]).includes(lower)) addUnique(parsed.tiers, lower as Tier);
        else ok = false;
        break;
      case 'wcag': {
        const sc = parseWcag(value);
        if (sc) addUnique(parsed.wcag, sc);
        else ok = false;
        break;
      }
      case 'rule': {
        const rule = parseRule(value);
        if (rule) addUnique(parsed.rules, rule);
        else ok = false;
        break;
      }
      case 'status':
        if ((SEARCH_STATUSES as readonly string[]).includes(lower))
          addUnique(parsed.statuses, lower as SearchStatus);
        else ok = false;
        break;
      case 'scanned': {
        const filter = parseScanned(value);
        if (filter) addUnique(parsed.scanned, filter, (a, b) => a.op === b.op && a.days === b.days);
        else ok = false;
        break;
      }
      case 'site': {
        const site = parseSite(value);
        if (site) addUnique(parsed.sites, site);
        else ok = false;
        break;
      }
      case 'client':
        if (value.length > 0 && value.length <= MAX_CLIENT_LENGTH) addUnique(parsed.clients, value);
        else ok = false;
        break;
      default:
        // Not a filter key (a URL such as https://…, a time such as 10:30): plain text.
        addText(`${token.key}:${token.value}`);
        continue;
    }
    if (!ok) {
      const shown = `${key}:${value}`;
      parsed.warnings.push(`"${shown}": ${HINTS[key] as string}. Searched for it as text.`);
      addText(shown);
    }
  }
  return parsed;
}

/** Quotes a value when it would not read back as one value; drops `"`, which can't be quoted. */
function formatValue(value: string, quoteColon: boolean): string {
  const clean = value.replace(/"/g, '');
  let quote = clean === '';
  for (const c of clean) {
    if (isSpace(c) || (quoteColon && c === ':')) {
      quote = true;
      break;
    }
  }
  return quote ? `"${clean}"` : clean;
}

/**
 * The canonical text of a parsed query: filters in a fixed order (tier, wcag, rule, status,
 * scanned, site, client), then the free text. `parseQuery(formatQuery(q))` gives `q` back, less
 * its warnings.
 */
export function formatQuery(parsed: ParsedQuery): string {
  const parts: string[] = [];
  for (const t of parsed.tiers) parts.push(`tier:${t}`);
  for (const sc of parsed.wcag) parts.push(`wcag:${sc}`);
  for (const r of parsed.rules) parts.push(`rule:${formatValue(r, false)}`);
  for (const s of parsed.statuses) parts.push(`status:${s}`);
  for (const s of parsed.scanned) parts.push(`scanned:${s.op}${s.days}d`);
  for (const s of parsed.sites) parts.push(`site:${formatValue(s, false)}`);
  for (const c of parsed.clients) parts.push(`client:${formatValue(c, false)}`);
  for (const t of parsed.text) parts.push(formatValue(t, true));
  return parts.join(' ');
}

/** True when `parsed` has no filters and no text: it matches everything. */
export function isEmptyQuery(parsed: ParsedQuery): boolean {
  return (
    parsed.tiers.length === 0 &&
    parsed.wcag.length === 0 &&
    parsed.rules.length === 0 &&
    parsed.statuses.length === 0 &&
    parsed.scanned.length === 0 &&
    parsed.sites.length === 0 &&
    parsed.clients.length === 0 &&
    parsed.text.length === 0
  );
}

const hasLetterOrDigit = (term: string): boolean => /[\p{L}\p{N}]/u.test(term);

/**
 * Turns free-text terms into a safe FTS5 MATCH expression: each term becomes an FTS5 string
 * (`"` doubled inside) with a trailing `*`, so it's a prefix search for the words of the term in
 * order, and the terms AND together. User text is never FTS5 syntax, so `NEAR(`, `-`, `*`, `:` and
 * quotes are just characters. Terms with no letter or digit can't match anything (the tokenizer
 * drops everything else), so they are returned in `ignored`. `match` is undefined when no term is
 * left.
 */
export function ftsMatchExpression(terms: readonly string[]): {
  match?: string;
  ignored: string[];
} {
  const kept: string[] = [];
  const ignored: string[] = [];
  for (const term of terms) {
    if (hasLetterOrDigit(term)) kept.push(`"${term.replace(/"/g, '""')}"*`);
    else ignored.push(term);
  }
  return kept.length > 0 ? { match: kept.join(' '), ignored } : { ignored };
}
