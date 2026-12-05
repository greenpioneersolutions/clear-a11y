import { parseRobots, robotsAllows, type Robots } from './robots.js';
import { parseSitemap } from './sitemap.js';

export interface CrawlOptions {
  /** Explicit targets. Crawling never leaves the origins of these URLs when sameOrigin is true. */
  start: readonly string[];
  maxPages: number;
  sameOrigin: boolean;
  /** Patterns a discovered URL must match (substring, or `*` wildcards). Empty = everything. */
  include: readonly string[];
  exclude: readonly string[];
  /**
   * Seed the crawl from the targets' sitemaps (the `Sitemap:` lines of robots.txt, else
   * `/sitemap.xml`), on the targets' origins only. Needs a text source.
   */
  sitemap?: boolean;
  /**
   * Skip discovered pages that robots.txt disallows for the `clear-a11y` agent. The targets you
   * list are always scanned. Needs a text source.
   */
  robots?: boolean;
}

/** Returns the links found on a page (absolute or relative to that page). */
export type LinkSource = (url: string) => Promise<string[]>;

/** Fetches a text resource (robots.txt, a sitemap). Undefined when it is missing or not text. */
export type TextSource = (url: string) => Promise<{ status: number; text: string } | undefined>;

/** Upper limits for sitemap discovery. */
export const SITEMAP_LIMITS = { files: 10, urls: 5000 } as const;

const SKIP_EXT = /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|woff2?|css|js|json|xml|ico)$/i;

/** Absolute http(s) URL without the fragment, or undefined for anything we should not visit. */
export function normalizeUrl(raw: string, base?: string): string | undefined {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    u.hash = '';
    return u.href;
  } catch {
    return undefined;
  }
}

export function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(escaped);
}

export function isAllowed(
  url: string,
  options: CrawlOptions,
  origins: ReadonlySet<string>,
): boolean {
  const u = new URL(url);
  if (options.sameOrigin && !origins.has(u.origin)) return false;
  if (SKIP_EXT.test(u.pathname)) return false;
  if (options.include.length && !options.include.some((p) => patternToRegExp(p).test(url)))
    return false;
  return !options.exclude.some((p) => patternToRegExp(p).test(url));
}

async function fetchText(source: TextSource, url: string): Promise<string | undefined> {
  try {
    const res = await source(url);
    return res && res.status >= 200 && res.status < 300 ? res.text : undefined;
  } catch {
    return undefined;
  }
}

/** robots.txt of each origin (missing or failing robots.txt allows everything). */
export async function loadRobots(
  origins: Iterable<string>,
  source: TextSource,
): Promise<Map<string, Robots>> {
  const out = new Map<string, Robots>();
  for (const origin of origins) {
    const text = await fetchText(source, `${origin}/robots.txt`);
    out.set(origin, parseRobots(text ?? ''));
  }
  return out;
}

/**
 * Page URLs from the sitemaps of `origins`: the `Sitemap:` lines of their robots.txt when there
 * are any, else `<origin>/sitemap.xml`. Follows sitemap indexes. Only sitemaps and pages on those
 * origins are used, so a sitemap can't point the crawler at another host. Capped by `limits`.
 */
export async function sitemapUrls(
  origins: readonly string[],
  source: TextSource,
  robots: ReadonlyMap<string, Robots> = new Map(),
  limits: { files: number; urls: number } = SITEMAP_LIMITS,
): Promise<string[]> {
  const allowed = new Set(origins);
  const onOrigin = (u: string | undefined): u is string => !!u && allowed.has(new URL(u).origin);
  const queue: string[] = [];
  for (const origin of origins) {
    const listed = (robots.get(origin)?.sitemaps ?? [])
      .map((s) => normalizeUrl(s, `${origin}/`))
      .filter(onOrigin);
    queue.push(...(listed.length ? listed : [`${origin}/sitemap.xml`]));
  }
  const seen = new Set<string>();
  const urls: string[] = [];
  const found = new Set<string>();
  let files = 0;
  while (queue.length && files < limits.files && urls.length < limits.urls) {
    const sitemap = queue.shift() as string;
    if (seen.has(sitemap)) continue;
    seen.add(sitemap);
    files++;
    const text = await fetchText(source, sitemap);
    if (!text) continue;
    const parsed = parseSitemap(text, limits.urls * 2);
    for (const child of parsed.sitemaps.map((s) => normalizeUrl(s, sitemap)))
      if (onOrigin(child) && !seen.has(child)) queue.push(child);
    for (const page of parsed.urls.map((u) => normalizeUrl(u, sitemap))) {
      if (!onOrigin(page) || found.has(page)) continue;
      found.add(page);
      urls.push(page);
      if (urls.length >= limits.urls) break;
    }
  }
  return urls;
}

/**
 * Breadth-first discovery from the explicit targets. Targets themselves are always included.
 * With `sitemap`, pages from the targets' sitemaps are queued right after the targets; with
 * `robots`, discovered pages that robots.txt disallows are skipped. Both need `text`.
 */
export async function crawl(
  options: CrawlOptions,
  links: LinkSource,
  text?: TextSource,
): Promise<string[]> {
  const start = options.start.map((s) => normalizeUrl(s)).filter((s): s is string => !!s);
  const origins = new Set(start.map((s) => new URL(s).origin));
  const robots =
    text && (options.robots || options.sitemap)
      ? await loadRobots(origins, text)
      : new Map<string, Robots>();
  const permitted = (url: string) => {
    if (!isAllowed(url, options, origins)) return false;
    if (!options.robots) return true;
    const rules = robots.get(new URL(url).origin);
    return !rules || robotsAllows(rules, url);
  };
  const seen = new Set<string>(start);
  const result: string[] = [];
  const queue = [...start];
  if (options.sitemap && text) {
    for (const url of await sitemapUrls([...origins], text, robots)) {
      if (!seen.has(url) && permitted(url)) {
        seen.add(url);
        queue.push(url);
      }
    }
  }
  while (queue.length && result.length < options.maxPages) {
    const url = queue.shift() as string;
    result.push(url);
    if (result.length >= options.maxPages) break;
    let found: string[] = [];
    try {
      found = await links(url);
    } catch {
      continue;
    }
    for (const raw of found) {
      const next = normalizeUrl(raw, url);
      if (next && !seen.has(next) && permitted(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return result;
}
