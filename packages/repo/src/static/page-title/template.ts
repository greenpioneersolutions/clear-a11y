/**
 * An HTML template that keeps a framework's or an editor's default `<title>` (WCAG 2.4.2, follow-up
 * to #203): "Vite App", "Vite + React + TS", "React App", "Document", or an Angular CLI project's
 * own name ("MyApp" for `my-app`). Pure functions; the `<title>` element is found and read by hand
 * (no regular expressions over the file).
 */

/** Lint rule id; findings use `repo/page-title/default-title`. */
export const DEFAULT_TITLE_RULE = 'page-title/default-title';

/** Longest title text read. Default titles are short; a longer title is someone's own. */
const MAX_TITLE = 300;

/** Default titles, lowercased, and the template or tool that writes them. */
const DEFAULT_TITLES: ReadonlyMap<string, string> = new Map([
  ['vite app', 'the Vite template'],
  ['react app', 'Create React App'],
  ['webpack app', 'html-webpack-plugin'],
  ['ionic app', 'the Ionic starter'],
  ['document', "an editor's HTML boilerplate"],
  ['untitled', "an editor's HTML boilerplate"],
  ['untitled document', "an editor's HTML boilerplate"],
  ['insert title here', "an editor's HTML boilerplate"],
  ['page title', "an editor's HTML boilerplate"],
]);

/** Libraries in `create-vite` template titles: "Vite + React", "Vite + Vue + TS". */
const VITE_LIBRARIES = new Set(['react', 'vue', 'svelte', 'preact', 'lit', 'solid', 'qwik', 'ts']);

/** "Vite + React + TS" -> true. Split on "+", so no regular expression runs over the title. */
function isViteTemplateTitle(lower: string): boolean {
  const parts = lower.split('+').map((p) => p.trim());
  if (parts[0] !== 'vite' || parts.length < 2 || parts.length > 3) return false;
  const rest = parts.slice(1);
  if (!rest.every((p) => VITE_LIBRARIES.has(p))) return false;
  // "TS" only comes last.
  return rest.slice(0, -1).every((p) => p !== 'ts');
}

/** "my-app" -> "MyApp", the title `ng new my-app` writes. */
export function pascalCase(name: string): string {
  return name
    .split(/[-_\s]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

/**
 * Pure: the template or tool whose default `title` this is, or undefined. `angularProjects` are
 * the project names in the package's `angular.json`: `ng new my-app` titles the page "MyApp".
 * Only names with a hyphen or underscore count, so a project named after its product ("shop" ->
 * "Shop") isn't taken for a default.
 */
export function defaultTitleSource(
  title: string,
  angularProjects: readonly string[] = [],
): string | undefined {
  const text = title.trim();
  const lower = text.toLowerCase();
  const known = DEFAULT_TITLES.get(lower);
  if (known) return known;
  if (isViteTemplateTitle(lower)) return 'the Vite template';
  for (const name of angularProjects)
    if ((name.includes('-') || name.includes('_')) && text === pascalCase(name))
      return 'the Angular CLI';
  return undefined;
}

/** The `<title>` element found in a document. */
export interface TemplateTitle {
  /** Offset of `<title`. */
  offset: number;
  /** The text, whitespace collapsed, with the common character references decoded. */
  text: string;
  /** The text holds template code (`<%= title %>`, `{{ title }}`, `%VITE_TITLE%`). */
  templated: boolean;
}

/** Character references decoded in a title; `&amp;` last, so `&amp;lt;` stays `&lt;`. */
const ENTITIES: ReadonlyArray<[string, string]> = [
  ['&plus;', '+'],
  ['&#43;', '+'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&nbsp;', ' '],
  ['&amp;', '&'],
];

function decode(text: string): string {
  let out = text;
  for (const [entity, ch] of ENTITIES) out = out.split(entity).join(ch);
  return out;
}

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

/**
 * Pure: the first `<title>` element of an HTML document (outside comments and `<svg>`), or null.
 * Reads at most `MAX_TITLE` characters of text.
 */
export function findTemplateTitle(code: string): TemplateTitle | null {
  const lower = code.toLowerCase();
  let i = lower.indexOf('<');
  while (i >= 0) {
    if (lower.startsWith('<!--', i)) {
      const end = lower.indexOf('-->', i + 4);
      if (end < 0) return null;
      i = lower.indexOf('<', end + 3);
      continue;
    }
    // An SVG's own <title> names the graphic, not the page.
    if (
      lower.startsWith('<svg', i) &&
      (isSpace(lower.charAt(i + 4)) || lower.charAt(i + 4) === '>')
    ) {
      const end = lower.indexOf('</svg', i + 4);
      if (end < 0) return null;
      i = lower.indexOf('<', end + 5);
      continue;
    }
    if (lower.startsWith('<body', i)) return null;
    const after = lower.charAt(i + 6);
    if (lower.startsWith('<title', i) && (isSpace(after) || after === '>')) {
      const open = lower.indexOf('>', i + 6);
      if (open < 0) return null;
      const close = lower.indexOf('</title', open + 1);
      const stop = close < 0 ? open + 1 + MAX_TITLE : Math.min(close, open + 1 + MAX_TITLE);
      const raw = code.slice(open + 1, stop);
      let templated = false;
      for (const ch of raw) if ('{}<>%$@'.includes(ch)) templated = true;
      return { offset: i, text: decode(raw).split(/\s/).filter(Boolean).join(' '), templated };
    }
    i = lower.indexOf('<', i + 1);
  }
  return null;
}

/** The lint message: `<title> is "Vite App", the default title of the Vite template, ….` */
export function defaultTitleMessage(title: string, source: string): string {
  const safe = title.replace(/"/g, '');
  return `<title> is "${safe}", the default title of ${source}, and no code in this app sets another title.`;
}

/** Reads the title and its source back out of a `defaultTitleMessage`. */
export function defaultTitleParts(message: string): { title?: string; source?: string } {
  const prefix = '<title> is "';
  if (!message.startsWith(prefix)) return {};
  const end = message.indexOf('", the default title of ', prefix.length);
  if (end < 0) return {};
  const start = end + '", the default title of '.length;
  const stop = message.indexOf(', and no code', start);
  return {
    title: message.slice(prefix.length, end),
    ...(stop >= 0 ? { source: message.slice(start, stop) } : {}),
  };
}
