/**
 * Checks that keep our pages for axe-core rules (`docs/rules/static/<axe-id>.md`) in step with the
 * installed axe-core. Shared by the knowledge generator and the docs site build, so an axe-core
 * upgrade that changes a rule fails both with the same message.
 */

/** An axe rule as `axeRuleCatalog()` (@clear-a11y/engine-static) describes it. */
export interface AxeCatalogRule {
  id: string;
  /** WCAG success criteria from the rule's tags. */
  wcag: readonly string[];
  /** The rule's Deque University page for the installed axe-core version. */
  helpUrl: string;
}

/** The parts of an axe page the checks read. */
export interface AxePageFacts {
  /** Repo-relative path, named in every message. */
  path: string;
  /** The frontmatter `wcag` value. */
  wcag: string | readonly string[] | undefined;
  /** The page's Markdown, frontmatter optional. */
  markdown: string;
}

const DEQUE_RULE_URL = /https?:\/\/dequeuniversity\.com\/rules\/axe\/[^\s)>\]"'`]+/g;

/** The body of a `## <heading>` section, outside code fences; '' when the page has none. */
export function markdownSection(markdown: string, heading: string): string {
  const want = heading.trim().toLowerCase();
  const out: string[] = [];
  let fence: string | undefined;
  let inside = false;
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = undefined;
    }
    const h2 = fence || marker ? undefined : h2Text(line);
    if (h2 !== undefined) {
      inside = h2.trim().toLowerCase() === want;
      continue;
    }
    if (inside) out.push(line);
  }
  return out.join('\n').trim();
}

/** The text of a `## heading` line (closing `#`s removed), or undefined. Linear, no backtracking. */
function h2Text(line: string): string | undefined {
  const open = /^##\s+/.exec(line);
  if (!open) return undefined;
  const text = line.slice(open[0].length).trimEnd();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  return text.slice(0, end);
}

const TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '/']);

/**
 * A URL without its query string or fragment and without trailing punctuation. Plain string
 * scanning, so long runs of `#`, `?` or `,` in a page or in axe-core's data stay linear.
 */
export function normalizeUrl(url: string): string {
  const query = url.indexOf('?');
  const hash = url.indexOf('#');
  let end = Math.min(query === -1 ? url.length : query, hash === -1 ? url.length : hash);
  while (end > 0 && TRAILING_PUNCTUATION.has(url.charAt(end - 1))) end--;
  return url.slice(0, end);
}

const list = (value: AxePageFacts['wcag']): string[] =>
  value === undefined ? [] : typeof value === 'string' ? [value] : [...value];

/**
 * Drift between one axe page and the axe-core catalog: its `wcag` must equal the rule's criteria,
 * and "Further reading" must link the rule's Deque University page for the installed version (the
 * version is in the URL, so an upgrade changes it). A missing `wcag` or "Further reading" section
 * is left to the callers' format checks.
 * Returns one message per problem, each naming the page to update. Whether the rule still exists
 * is checked by the callers, which know the whole catalog.
 */
export function axePageCatalogDrift(
  page: AxePageFacts,
  rule: AxeCatalogRule,
  axeVersion: string,
): string[] {
  const errors: string[] = [];
  const pageWcag = list(page.wcag);
  const catalogWcag = [...rule.wcag];
  const same =
    pageWcag.length === catalogWcag.length && catalogWcag.every((sc) => pageWcag.includes(sc));
  if (pageWcag.length > 0 && !same)
    errors.push(
      `${page.path}: the frontmatter lists WCAG ${pageWcag.join(', ')}, but axe-core ${axeVersion} tags "${rule.id}" with ${catalogWcag.join(', ') || 'no WCAG criterion'}. Update "wcag" in the frontmatter (and the **WCAG:** line), and check that the page still describes what the rule checks.`,
    );
  const reading = markdownSection(page.markdown, 'Further reading');
  // Links to this rule's page; a link to a related axe rule is left alone.
  const links = [...new Set((reading.match(DEQUE_RULE_URL) ?? []).map(normalizeUrl))].filter(
    (url) => url.split('/').pop() === rule.id,
  );
  const expected = normalizeUrl(rule.helpUrl);
  if (reading && links.length === 0)
    errors.push(
      `${page.path}: "Further reading" has no link to the axe-core rule on Deque University. Add ${expected}.`,
    );
  for (const url of links)
    if (url !== expected)
      errors.push(
        `${page.path}: "Further reading" links ${url}, but axe-core ${axeVersion} documents "${rule.id}" at ${expected}. Update the link, and reread the page against the axe-core ${axeVersion} rule.`,
      );
  return errors;
}
