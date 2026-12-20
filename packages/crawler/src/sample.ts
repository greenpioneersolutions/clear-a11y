/**
 * A WCAG-EM style page sample (#183). WCAG-EM (https://www.w3.org/TR/WCAG-EM/) step 3 picks the
 * pages an evaluation looks at: common pages (3a), essential functionality (3b), a variety of
 * page types (3c), and a random sample (3e). This module proposes such a sample from the pages a
 * crawl found and the templates they were grouped into. It is pure and deterministic: the same
 * pages and the same seed always give the same sample.
 */
import {
  groupByTemplate,
  type PageShape,
  type PageTemplate,
  type TemplateOptions,
} from './template.js';

/** Common pages WCAG-EM asks for, recognized by URL path or page title. */
export const COMMON_PAGE_KINDS = ['home', 'contact', 'help', 'legal', 'accessibility'] as const;
export type CommonPageKind = (typeof COMMON_PAGE_KINDS)[number];

/** Why a page is in the sample. */
export type SampleReason = 'common' | 'essential' | 'template' | 'random';

const KIND_WORDS: Record<Exclude<CommonPageKind, 'home'>, readonly string[]> = {
  contact: ['contact', 'contacts', 'kontakt', 'contacto'],
  help: ['help', 'support', 'faq', 'faqs'],
  legal: ['privacy', 'terms', 'legal', 'cookies', 'cookie', 'imprint', 'impressum', 'disclaimer'],
  accessibility: ['accessibility', 'a11y'],
};

/** The order kinds are tried in: the most specific first. */
const KIND_ORDER = ['accessibility', 'legal', 'help', 'contact'] as const;

/** Words that may stand next to a kind word, as in "Contact us" or "Terms of service". */
const FILLER = new Set(
  'us our and the of to in a an get touch page policy policies statement notice center centre conditions use service services information info frequently asked questions customer'.split(
    ' ',
  ),
);

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The kind a run of words names, when every word is a kind word or filler ("Privacy policy",
 * "contact-us"), so a product called "Privacy screen" isn't taken for a legal page.
 */
function kindOfWords(list: readonly string[]): Exclude<CommonPageKind, 'home'> | undefined {
  if (list.length === 0) return undefined;
  for (const kind of KIND_ORDER) {
    const own = KIND_WORDS[kind];
    if (list.some((w) => own.includes(w)) && list.every((w) => own.includes(w) || FILLER.has(w)))
      return kind;
  }
  return undefined;
}

/**
 * The kind of common page `url` is, if any. The home page is the site URL itself (or its
 * `index.html`). Other kinds come from a path segment made only of a kind word and filler
 * (`/contact-us`, `/legal/privacy-policy`), else from the first part of the page title (before
 * ` | `, ` - ` or ` – `, so a site name in every title doesn't count). `accessibility` wins over
 * `legal`, which wins over `help` and `contact`.
 */
export function commonPageKind(
  url: string,
  site: string,
  title?: string,
): CommonPageKind | undefined {
  const u = new URL(url);
  const home = new URL(site);
  const path = u.pathname.replace(/\/(index|default)\.html?$/i, '/');
  if (u.origin === home.origin && path === home.pathname && !u.search) return 'home';
  const segments = u.pathname
    .split('/')
    .map((s) => kindOfWords(words(s.replace(/\.[a-z0-9]+$/i, ''))))
    .filter((k) => k !== undefined);
  const fromPath = KIND_ORDER.find((k) => segments.includes(k));
  if (fromPath) return fromPath;
  const first = (title ?? '').split(/\s[|\-–—]\s/)[0] ?? '';
  return kindOfWords(words(first));
}

/** A 32-bit hash of a string (FNV-1a), to seed the random generator. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded random generator (mulberry32): the same seed always gives the same numbers in [0, 1). */
export function seededRandom(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` items picked from `items` by the seeded generator, in the order they were picked. */
export function seededPick<T>(items: readonly T[], count: number, seed: string): T[] {
  const pool = [...items];
  const random = seededRandom(seed);
  const n = Math.max(0, Math.min(count, pool.length));
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j] as T, pool[i] as T];
  }
  return pool.slice(0, n);
}

export interface SampleOptions {
  /** The site URL: the home page. */
  site: string;
  /** Seed for the random pages. Record it to get the same sample again. */
  seed: string;
  /** Representatives per template: 1 or 2. Default 1. */
  perTemplate?: 1 | 2;
  /** Pages of essential flows the user names (WCAG-EM 3b). Always in the sample. */
  essential?: readonly string[];
  /** Random pages, as a share of the structured sample (WCAG-EM 3e). Default 0.1 (10%). */
  randomShare?: number;
  /** Options for grouping pages into templates. */
  template?: TemplateOptions;
}

export interface SampledPage {
  url: string;
  /** The id of the page's template. */
  template: string;
  /** Why the page is in the sample, first reason first. */
  reasons: SampleReason[];
  /** The kind of common page, when `reasons` includes `common`. */
  kind?: CommonPageKind;
}

/** A proposed sample, with everything needed to reproduce and explain it. */
export interface PageSample {
  site: string;
  seed: string;
  perTemplate: 1 | 2;
  randomShare: number;
  /** How many pages were considered. */
  pages: number;
  templates: PageTemplate[];
  /** The sample: common pages, essential pages, template representatives, then random pages. */
  sample: SampledPage[];
  /**
   * Each page that is not in the sample, with the sampled page of its template that stands for it
   * ("covered by representative").
   */
  coveredBy: Record<string, string>;
}

export const SAMPLE_DEFAULTS = { perTemplate: 1, randomShare: 0.1 } as const;

/**
 * Proposes a WCAG-EM style sample from `pages` (in crawl order):
 * 1. common pages: the home page, then one each of contact, help, legal and accessibility
 *    statement, when they exist (the one with the shortest path);
 * 2. the essential pages the user names, in their order;
 * 3. representatives: for each template, its pages already sampled count first; then its first
 *    page, then (with `perTemplate: 2`) the page least like the first, until it has `perTemplate`;
 * 4. random pages: `randomShare` of the structured sample (rounded up), picked with the seed from
 *    the remaining pages sorted by URL, so crawl order doesn't change which are picked.
 */
export function proposeSample(pages: readonly PageShape[], options: SampleOptions): PageSample {
  const perTemplate = options.perTemplate ?? SAMPLE_DEFAULTS.perTemplate;
  const randomShare = options.randomShare ?? SAMPLE_DEFAULTS.randomShare;
  if (!(randomShare >= 0 && randomShare <= 1)) throw new Error('randomShare must be from 0 to 1.');
  const essential = (options.essential ?? []).filter((u, i, all) => all.indexOf(u) === i);
  const known = new Set(pages.map((p) => p.url));
  const all: PageShape[] = [
    ...pages,
    ...essential.filter((u) => !known.has(u)).map((url) => ({ url })),
  ];
  const seen = new Set<string>();
  const unique = all.filter((p) => !seen.has(p.url) && seen.add(p.url));

  const templates = groupByTemplate(unique, options.template);
  const templateOf = new Map<string, PageTemplate>();
  for (const t of templates) for (const m of t.members) templateOf.set(m.url, t);

  const picked = new Map<string, SampledPage>();
  const add = (url: string, reason: SampleReason, kind?: CommonPageKind) => {
    const existing = picked.get(url);
    if (existing) {
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
      return;
    }
    const entry: SampledPage = {
      url,
      template: (templateOf.get(url) as PageTemplate).id,
      reasons: [reason],
    };
    if (kind) entry.kind = kind;
    picked.set(url, entry);
  };

  // 1. Common pages: the shortest path of each kind.
  const depth = (url: string) => new URL(url).pathname.split('/').filter(Boolean).length;
  for (const kind of COMMON_PAGE_KINDS) {
    const match = unique
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => commonPageKind(p.url, options.site, p.title) === kind)
      .sort((a, b) => depth(a.p.url) - depth(b.p.url) || a.i - b.i)[0];
    if (match) add(match.p.url, 'common', kind);
  }

  // 2. Essential flows.
  for (const url of essential) add(url, 'essential');

  // 3. Template representatives.
  for (const t of templates) {
    let count = t.members.filter((m) => picked.has(m.url)).length;
    const candidates = [
      t.members[0],
      ...[...t.members.slice(1)].sort((a, b) => a.similarity - b.similarity),
    ];
    for (const m of candidates) {
      if (count >= perTemplate) break;
      if (!m || picked.has(m.url)) continue;
      add(m.url, 'template');
      count++;
    }
  }

  // 4. Random pages.
  const structured = picked.size;
  const rest = unique
    .map((p) => p.url)
    .filter((u) => !picked.has(u))
    .sort();
  const randomCount = Math.ceil(structured * randomShare);
  for (const url of seededPick(rest, randomCount, options.seed)) add(url, 'random');

  // Every other page is covered by the first sampled page of its template.
  const coveredBy: Record<string, string> = {};
  for (const t of templates) {
    const rep = t.members.find((m) => picked.has(m.url))?.url;
    for (const m of t.members) if (!picked.has(m.url) && rep) coveredBy[m.url] = rep;
  }

  return {
    site: options.site,
    seed: options.seed,
    perTemplate,
    randomShare,
    pages: unique.length,
    templates,
    sample: [...picked.values()],
    coveredBy,
  };
}
