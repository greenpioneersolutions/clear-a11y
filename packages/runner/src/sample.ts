import { launchBrowser, type BrowserSession } from '@clear-a11y/browser';
import type { ClearA11yConfig } from '@clear-a11y/core';
import {
  browserPageVisit,
  normalizeUrl,
  proposeSample,
  type LinkSource,
  type PageSample,
  type PageShape,
  type PageVisit,
  type TextSource,
} from '@clear-a11y/crawler';
import { discoverPages } from './discover.js';

/** What `sampleSite` fetches with. Tests pass fakes so they need no browser or network. */
export interface SampleSiteDeps {
  /** Loads a page and returns its links and shape. Default: a real browser (`browserPageVisit`). */
  visit?: PageVisit;
  /** robots.txt and sitemaps. Default: a real browser. */
  text?: TextSource;
  /** A browser session to fetch with. Default: one is launched and closed again. */
  session?: BrowserSession;
}

export interface SampleSiteOptions {
  /** Seed for the random pages. */
  seed: string;
  /** Representatives per template: 1 or 2. Default 1. */
  perTemplate?: 1 | 2;
  /** Pages of essential flows, on the site's origin. Always in the sample. */
  essential?: readonly string[];
  /** Random pages as a share of the structured sample. Default 0.1. */
  randomShare?: number;
  /** Use these pages instead of discovering them (each is still loaded once for its shape). */
  urls?: readonly string[];
}

/** A proposed sample, plus how its pages were found. */
export interface SiteSample extends PageSample {
  discovery: {
    /** `crawl`: sitemap and links; `urls`: the list the user gave. */
    method: 'crawl' | 'urls';
    /** True when discovery stopped at `crawl.maxPages`: the site may have more pages. */
    capped: boolean;
  };
  /** Pages that didn't load, so they were grouped by URL pattern only. */
  unreadable: string[];
}

type SampleConfig = Pick<ClearA11yConfig, 'crawl' | 'timeoutMs' | 'auth'>;

/**
 * Proposes a WCAG-EM style page sample for `site` (#183). Finds the pages the way the coverage
 * map does (`discoverPages`: sitemap and same-origin links, within the crawl settings), or takes
 * `options.urls`, loads each page once to read its DOM skeleton, groups the pages into templates
 * and picks the sample (`proposeSample` in @clear-a11y/crawler). Never leaves the site's origin:
 * essential pages and listed URLs on another origin are rejected.
 */
export async function sampleSite(
  site: string,
  config: SampleConfig,
  options: SampleSiteOptions,
  deps: SampleSiteDeps = {},
): Promise<SiteSample> {
  const start = normalizeUrl(site);
  if (!start) throw new Error(`Not an http(s) URL: ${site}`);
  const origin = new URL(start).origin;
  const onSite = (list: readonly string[] | undefined, what: string): string[] =>
    (list ?? []).map((raw) => {
      const url = normalizeUrl(raw, start);
      if (!url || new URL(url).origin !== origin)
        throw new Error(`${what} ${raw} is not on ${origin}.`);
      return url;
    });
  const essential = onSite(options.essential, 'The essential page');
  const listed = options.urls ? onSite(options.urls, 'The page') : undefined;

  const needsBrowser = !deps.visit || (!listed && !deps.text);
  const session =
    deps.session ??
    (needsBrowser ? await launchBrowser({ storageState: config.auth.storageState }) : undefined);
  try {
    const visit = deps.visit ?? browserPageVisit(session as BrowserSession, config.timeoutMs);
    const shapes = new Map<string, PageShape>();
    const tried = new Set<string>();
    const load = async (url: string) => {
      tried.add(url);
      const v = await visit(url);
      shapes.set(url, v.shape);
      return v.links;
    };

    let pages: string[];
    let capped = false;
    if (listed) {
      pages = listed;
    } else {
      // Discovery visits each page for its links; the same visit records its shape.
      const links: LinkSource = load;
      const found = await discoverPages(start, config, {
        links,
        ...(deps.text ? { text: deps.text } : {}),
        ...(session ? { session } : {}),
      });
      pages = found.pages;
      capped = found.capped;
    }

    const all = [...new Set([...pages, ...essential])];
    const unreadable: string[] = [];
    for (const url of all) {
      if (shapes.has(url)) continue;
      if (!tried.has(url)) await load(url).catch(() => undefined);
      if (!shapes.has(url)) unreadable.push(url);
    }

    const sample = proposeSample(
      all.map((url) => shapes.get(url) ?? { url }),
      {
        site: start,
        seed: options.seed,
        essential,
        ...(options.perTemplate ? { perTemplate: options.perTemplate } : {}),
        ...(options.randomShare !== undefined ? { randomShare: options.randomShare } : {}),
      },
    );
    return { ...sample, discovery: { method: listed ? 'urls' : 'crawl', capped }, unreadable };
  } finally {
    if (!deps.session && session) await session.close();
  }
}
