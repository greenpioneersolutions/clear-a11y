/**
 * A small prefix search index, built when a report is written and queried in the browser.
 * No network, no dependencies: sorted terms, posting lists of doc numbers, and binary search.
 */
export type SearchKind = 'view' | 'problem' | 'page' | 'wcag' | 'finding';

/** What the writer indexes. `text` is searched but not stored. */
export interface SearchDoc {
  kind: SearchKind;
  title: string;
  subtitle: string;
  href: string;
  text: string;
}

/** What a search returns (and what the index stores per doc). */
export interface SearchHit {
  kind: SearchKind;
  title: string;
  subtitle: string;
  href: string;
}

export interface SearchIndex {
  v: 1;
  docs: SearchHit[];
  /** Every term, sorted by UTF-16 code unit (the default `sort()`). */
  terms: string[];
  /** `postings[i]` lists the docs (ascending) that contain `terms[i]`. */
  postings: number[][];
}

const SPLIT = /[^\p{L}\p{M}\p{N}.]+/u;
const KIND_ORDER: readonly SearchKind[] = ['view', 'problem', 'page', 'wcag', 'finding'];

/** Drops leading and trailing dots. A loop, not a regex: a long run of dots stays linear. */
function trimDots(word: string): string {
  let start = 0;
  let end = word.length;
  while (start < end && word[start] === '.') start++;
  while (end > start && word[end - 1] === '.') end--;
  return word.slice(start, end);
}

/** Dotted words with more parts than this get no dotted ends (page text is untrusted). */
const MAX_END_PARTS = 4;

/**
 * Lowercased whole words, as typed. Dots stay inside words ("1.4.3", "example.com"). Combining
 * marks stay in their word (Devanagari vowel signs, accents), and text is NFC-normalised, so the
 * index and a query typed with decomposed accents agree.
 */
function words(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.normalize('NFC').toLowerCase().split(SPLIT)) {
    const word = trimDots(raw);
    if (word) out.add(word);
  }
  return [...out];
}

/**
 * The terms indexed for some text: each word, the parts of a dotted word ("1", "4", "3") and,
 * for short dotted words, their dotted ends ("4.3" for "1.4.3", "example.com" for
 * "www.example.com"), so the end of a criterion number matches as a prefix.
 */
export function tokenize(text: string): string[] {
  const out = new Set<string>();
  for (const word of words(text)) {
    out.add(word);
    if (!word.includes('.')) continue;
    const parts = word.split('.');
    for (const part of parts) if (part) out.add(part);
    if (parts.length > MAX_END_PARTS) continue;
    for (let i = 1; i < parts.length - 1; i++) out.add(parts.slice(i).join('.'));
  }
  return [...out];
}

export function buildSearchIndex(docs: readonly SearchDoc[]): SearchIndex {
  const map = new Map<string, number[]>();
  docs.forEach((doc, i) => {
    for (const term of tokenize(`${doc.title} ${doc.subtitle} ${doc.text}`)) {
      const list = map.get(term);
      if (list) list.push(i);
      else map.set(term, [i]);
    }
  });
  const terms = [...map.keys()].sort();
  return {
    v: 1,
    docs: docs.map(({ kind, title, subtitle, href }) => ({ kind, title, subtitle, href })),
    terms,
    postings: terms.map((t) => map.get(t) ?? []),
  };
}

function lowerBound(terms: readonly string[], prefix: string): number {
  let lo = 0;
  let hi = terms.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((terms[mid] as string) < prefix) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function docsWithPrefix(index: SearchIndex, prefix: string): Set<number> {
  const out = new Set<number>();
  for (let i = lowerBound(index.terms, prefix); i < index.terms.length; i++) {
    if (!(index.terms[i] as string).startsWith(prefix)) break;
    for (const d of index.postings[i] ?? []) out.add(d);
  }
  return out;
}

/**
 * Docs matching every query word as a prefix of an indexed term. Query words are taken whole
 * ("1.4.3" is one word, not four), so each counts once. Title hits first, then by kind, then
 * doc order.
 */
export function searchIndex(index: SearchIndex, query: string, limit = 50): SearchHit[] {
  const typed = words(query);
  if (!typed.length) return [];
  let hits: Set<number> | undefined;
  for (const word of typed) {
    const found = docsWithPrefix(index, word);
    hits = hits ? new Set([...hits].filter((d) => found.has(d))) : found;
    if (!hits.size) return [];
  }
  const score = (i: number) => {
    const title = tokenize((index.docs[i] as SearchHit).title);
    return typed.filter((w) => title.some((t) => t.startsWith(w))).length;
  };
  const kind = (i: number) => KIND_ORDER.indexOf((index.docs[i] as SearchHit).kind);
  return [...(hits ?? [])]
    .map((i) => ({ i, s: score(i) }))
    .sort((a, b) => b.s - a.s || kind(a.i) - kind(b.i) || a.i - b.i)
    .slice(0, limit)
    .map(({ i }) => index.docs[i] as SearchHit);
}
