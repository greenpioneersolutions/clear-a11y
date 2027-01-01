/**
 * URL normalization for Atlas (RFC 0003): one page, one key, however the URL was written.
 *
 * - lowercase the scheme and host;
 * - drop the fragment, the default port and any user name or password;
 * - treat `/a` and `/a/` as the same page (the root stays `/`);
 * - strip tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid` and similar);
 * - sort the remaining parameters, so `?b=2&a=1` and `?a=1&b=2` are one page.
 *
 * A site can keep only the parameters that make a separate page (`keepParams`). Targets that are
 * not web pages (a repo path, `app://…`, a Storybook story id) are returned unchanged with no site.
 */

/** Parameters that never make a separate page. Lowercase. `utm_*` is matched by prefix. */
export const TRACKING_PARAMS: readonly string[] = [
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'yclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'mc_cid',
  'mc_eid',
  '_ga',
  '_gl',
  '_hsenc',
  '_hsmi',
  'igshid',
  'ref_src',
];

export interface NormalizeOptions {
  /**
   * When set, only these query parameters are kept (after tracking parameters are removed); every
   * other parameter is dropped. Matched case-sensitively, as servers read them.
   */
  keepParams?: readonly string[];
}

export interface NormalizedUrl {
  /** The page key: the normalized URL, or the target unchanged when it isn't a web URL. */
  url: string;
  /** The site's origin (`https://example.com`), or undefined for targets that are not web pages. */
  site?: string;
}

const isTracking = (name: string): boolean => {
  const lower = name.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.includes(lower);
};

/** Removes trailing slashes from a path, keeping the root `/`. Written without a regex. */
function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 1 && path.charCodeAt(end - 1) === 47 /* / */) end--;
  return path.slice(0, end);
}

/** Normalizes one URL or target (see the module comment). Never throws. */
export function normalizeUrl(raw: string, options: NormalizeOptions = {}): NormalizedUrl {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: raw };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { url: raw };

  // URL already lowercases the scheme and host and drops default ports.
  parsed.hash = '';
  parsed.username = '';
  parsed.password = '';
  parsed.pathname = trimTrailingSlashes(parsed.pathname);

  const params = [...parsed.searchParams.entries()].filter(([name]) => {
    if (isTracking(name)) return false;
    return options.keepParams === undefined || options.keepParams.includes(name);
  });
  params.sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  parsed.search = params.length > 0 ? new URLSearchParams(params).toString() : '';

  return { url: parsed.toString(), site: parsed.origin };
}
