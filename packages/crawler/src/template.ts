/**
 * Page templates (#183): pages that share a layout, such as every product page of a shop, are
 * grouped by the shape of their DOM and the pattern of their URL, so an audit can test one or two
 * of each instead of all of them (WCAG-EM step 3c, "a variety of web page types").
 *
 * Everything here is pure and works on a DOM skeleton: the element tree with tag names and ARIA
 * roles only. Text, ids, classes and attribute values are never kept, so page content can't
 * change which template a page belongs to.
 */

/** One element of a page's skeleton: its tag name and explicit ARIA role, nothing else. */
export interface SkeletonNode {
  tag: string;
  role?: string;
  children: SkeletonNode[];
}

/** What the sampler knows about one page. `skeleton` is missing when the page didn't load. */
export interface PageShape {
  url: string;
  /** The page's `<title>`, used only to recognize common pages such as Contact. */
  title?: string;
  skeleton?: SkeletonNode;
}

/** The part of a DOM element `captureSkeleton` reads. Tests pass plain objects. */
export interface SkeletonElement {
  readonly tagName: string;
  getAttribute(name: string): string | null;
  readonly children: ArrayLike<SkeletonElement>;
}

/** Limits that keep a skeleton small on very large pages. */
export const SKELETON_LIMITS = { depth: 12, children: 200 } as const;

/**
 * The skeleton of `root` (normally `document.body`). Runs inside the page, so it is
 * self-contained: it must not use anything from outside its own body. Skips elements that don't
 * shape the layout (scripts, styles, templates, `hidden` elements) and doesn't go inside SVG.
 */
export function captureSkeleton(
  root: SkeletonElement,
  limits: { depth: number; children: number },
): SkeletonNode {
  const skip = new Set([
    'script',
    'style',
    'noscript',
    'template',
    'link',
    'meta',
    'base',
    'br',
    'wbr',
  ]);
  const opaque = new Set(['svg', 'math', 'iframe', 'object', 'canvas', 'video', 'audio', 'select']);
  const walk = (el: SkeletonElement, depth: number): SkeletonNode => {
    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') ?? '').trim().toLowerCase().split(/\s+/)[0];
    const node: SkeletonNode = { tag, children: [] };
    if (role) node.role = role;
    if (depth >= limits.depth || opaque.has(tag)) return node;
    const kids = el.children;
    for (let i = 0; i < kids.length && node.children.length < limits.children; i++) {
      const kid = kids[i];
      if (!kid) continue;
      const kidTag = kid.tagName.toLowerCase();
      if (skip.has(kidTag) || kid.getAttribute('hidden') !== null) continue;
      node.children.push(walk(kid, depth + 1));
    }
    return node;
  };
  return walk(root, 0);
}

const label = (n: SkeletonNode) => (n.role ? `${n.tag}[${n.role}]` : n.tag);

/**
 * A stable text form of the skeleton. Runs of identical siblings count once, so a list of 3
 * items and a list of 30 items give the same signature.
 */
export function templateSignature(node: SkeletonNode): string {
  const kids: string[] = [];
  for (const child of node.children) {
    const s = templateSignature(child);
    if (kids[kids.length - 1] !== s) kids.push(s);
  }
  return kids.length ? `${label(node)}(${kids.join(',')})` : label(node);
}

/** How deep `skeletonPaths` looks: deeper than this is page content, not layout. */
export const PATH_DEPTH = 8;

/** Every root-to-element path in the skeleton, such as `body>main[main]>article>h1`. */
export function skeletonPaths(node: SkeletonNode, maxDepth = PATH_DEPTH): Set<string> {
  const out = new Set<string>();
  const walk = (n: SkeletonNode, prefix: string, depth: number) => {
    const path = prefix ? `${prefix}>${label(n)}` : label(n);
    out.add(path);
    if (depth < maxDepth) for (const c of n.children) walk(c, path, depth + 1);
  };
  walk(node, '', 0);
  return out;
}

/**
 * Weighted Jaccard similarity of two sets: the weight of the shared items over the weight of all
 * items. Every item weighs 1 unless `weight` says otherwise. Two empty sets are equal (1).
 */
export function jaccard(
  a: ReadonlySet<string>,
  b: ReadonlySet<string>,
  weight: (item: string) => number = () => 1,
): number {
  let shared = 0;
  let all = 0;
  for (const x of a) {
    const w = weight(x);
    all += w;
    if (b.has(x)) shared += w;
  }
  for (const x of b) if (!a.has(x)) all += weight(x);
  return all === 0 ? 1 : shared / all;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path segment, or the placeholder for the part of it that changes between pages. */
function segmentPattern(seg: string, index: number): string {
  if (!seg) return seg;
  if (/^\d+$/.test(seg)) return ':n';
  if (UUID.test(seg) || (/^[0-9a-f]{8,}$/i.test(seg) && /\d/.test(seg))) return ':id';
  // Below the first level, a slug: words with a number in them, or three or more words.
  if (index > 1) {
    const words = seg.replace(/\.[a-z0-9]+$/i, '').split(/[-_]/);
    if (/\d/.test(seg) && words.length > 1) return ':slug';
    if (words.length >= 3) return ':slug';
  }
  return seg;
}

/**
 * The URL's pattern: its path with numbers, ids and slugs replaced by `:n`, `:id` and `:slug`,
 * plus the names (not values) of its query parameters. `https://a.test/products/42?c=red` gives
 * `/products/:n?c`.
 */
export function urlPattern(url: string): string {
  const u = new URL(url);
  const path = u.pathname
    .split('/')
    .map((s, i) => segmentPattern(s, i))
    .join('/');
  const params = [...new Set([...u.searchParams.keys()])].sort();
  return params.length ? `${path}?${params.join('&')}` : path;
}

/** True when the pattern has a placeholder, so other pages can share it. */
export const isVariablePattern = (pattern: string): boolean => /:(n|id|slug)\b/.test(pattern);

export interface TemplateOptions {
  /** Similarity a page needs to join a template. Default 0.7. */
  threshold?: number;
  /** Lower threshold when the page also has the same variable URL pattern. Default 0.5. */
  patternThreshold?: number;
  /**
   * Paths found on at least this share of the pages (the site's header, navigation and footer)
   * count for less, so pages are compared mostly by what differs. Default 0.9.
   */
  chromeShare?: number;
  /** How much a path on `chromeShare` of the pages counts, against 1 for other paths. Default 0.2. */
  chromeWeight?: number;
}

export const TEMPLATE_DEFAULTS = {
  threshold: 0.7,
  patternThreshold: 0.5,
  chromeShare: 0.9,
  chromeWeight: 0.2,
} as const satisfies Required<TemplateOptions>;

/** One page of a template, with its similarity to the template's first page (1 for that page). */
export interface TemplateMember {
  url: string;
  similarity: number;
  /** True when the page joined by its URL pattern alone, because a skeleton is missing. */
  byUrlOnly?: boolean;
}

/** Pages that share a layout. */
export interface PageTemplate {
  /** `t1`, `t2`, ... in the order the templates were first seen. */
  id: string;
  /** The URL patterns of the pages, most common first. */
  patterns: string[];
  /** The template's pages, in the order given; the first is the one the others were compared to. */
  members: TemplateMember[];
}

/** Paths found on at least `share` of the pages (and on more than one page): the site's chrome. */
function chromePaths(sets: readonly Set<string>[], share: number): Set<string> {
  const counts = new Map<string, number>();
  for (const s of sets) for (const p of s) counts.set(p, (counts.get(p) ?? 0) + 1);
  const min = Math.max(2, Math.ceil(sets.length * share));
  const out = new Set<string>();
  for (const [p, n] of counts) if (n >= min) out.add(p);
  return out;
}

/**
 * Groups pages into templates. Deterministic: the same pages in the same order give the same
 * templates. Pages are compared by their skeleton paths (weighted Jaccard similarity; paths on
 * `chromeShare` of the pages weigh `chromeWeight`). Each page is compared with the first page of
 * every template found so far and joins
 * the most similar one when the similarity reaches `threshold` (or `patternThreshold` when both
 * pages have the same variable URL pattern, such as `/products/:n`); otherwise it starts a new
 * template. Pages without a skeleton join a template only by an identical variable URL pattern.
 */
export function groupByTemplate(
  pages: readonly PageShape[],
  options: TemplateOptions = {},
): PageTemplate[] {
  const opts = { ...TEMPLATE_DEFAULTS, ...options };
  const seen = new Set<string>();
  const unique = pages.filter((p) => !seen.has(p.url) && seen.add(p.url));
  const features = unique.map((p) => (p.skeleton ? skeletonPaths(p.skeleton) : undefined));
  const chrome = chromePaths(
    features.filter((s): s is Set<string> => !!s),
    opts.chromeShare,
  );
  // Chrome still counts a little, so pages of a site with one main template (where most of the
  // template is on 90% of the pages) don't drift apart over one extra element.
  const weight = (path: string) => (chrome.has(path) ? opts.chromeWeight : 1);
  const signatures = unique.map((p) => (p.skeleton ? templateSignature(p.skeleton) : undefined));
  const patterns = unique.map((p) => urlPattern(p.url));

  const templates: { leader: number; members: TemplateMember[] }[] = [];
  unique.forEach((page, i) => {
    let best: { t: (typeof templates)[number]; score: number; byUrlOnly: boolean } | undefined;
    for (const t of templates) {
      const j = t.leader;
      const samePattern = patterns[i] === patterns[j] && isVariablePattern(patterns[i] as string);
      const fi = features[i];
      const fj = features[j];
      let score: number;
      let needed: number;
      let byUrlOnly = false;
      if (fi && fj) {
        score = signatures[i] === signatures[j] ? 1 : jaccard(fi, fj, weight);
        needed = samePattern ? opts.patternThreshold : opts.threshold;
      } else {
        // No skeleton on one side: only an identical variable URL pattern groups them.
        score = samePattern ? 1 : 0;
        needed = 1;
        byUrlOnly = true;
      }
      if (score >= needed && (!best || score > best.score)) best = { t, score, byUrlOnly };
    }
    if (best)
      best.t.members.push({
        url: page.url,
        similarity: round(best.score),
        ...(best.byUrlOnly ? { byUrlOnly: true } : {}),
      });
    else templates.push({ leader: i, members: [{ url: page.url, similarity: 1 }] });
  });

  const indexOf = new Map(unique.map((p, i) => [p.url, i]));
  return templates.map((t, n) => {
    const counts = new Map<string, number>();
    for (const m of t.members) {
      const pattern = patterns[indexOf.get(m.url) as number] as string;
      counts.set(pattern, (counts.get(pattern) ?? 0) + 1);
    }
    const ordered = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return {
      id: `t${n + 1}`,
      patterns: ordered.map(([p]) => p),
      members: t.members,
    };
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;
