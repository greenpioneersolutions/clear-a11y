import type { RuleMeta } from '@clear-a11y/core';

export const pageTitleDefaultRule: RuleMeta = {
  id: 'at/page-title-default',
  engine: 'engine-at',
  wcag: ['2.4.2'],
  tier: 'likely',
  title: 'Page title is a default or placeholder',
  description:
    'The page has a title, but it is a framework or editor default ("React App", "Vite + React", "Untitled Document", "Insert title here"), a placeholder ("Loading…"), a web address or file name, or a template value that was never filled in (`{{title}}`, `undefined`). The title is the first thing a screen reader announces and the text in the browser tab, history and bookmarks, so people can\'t tell what the page is or tell it apart from other tabs.',
  fix: "Give every page a title that says what is on it, most specific part first, then the site name: for example `<title>Order history – Northwind</title>`. In a single-page app, set `document.title` (or your router's title option) on every route.",
};

/** What kind of default or junk a title is. */
export type TitleProblemKind =
  'framework-default' | 'placeholder' | 'url' | 'file-name' | 'template-token';

export interface TitleProblem {
  kind: TitleProblemKind;
  /** The part of the title that matched, as written. */
  matched: string;
}

/**
 * Titles that starter templates and project generators ship with. Matched as the whole title,
 * after lower-casing and collapsing spaces.
 */
const FRAMEWORK_DEFAULTS = new Set([
  'react app', // Create React App
  'vite app', // older create-vite templates
  'vite-project', // create-vite's default project name
  'create next app', // create-next-app
  'new remix app', // Remix templates
  'ionic app', // Ionic starters
  'gatsby default starter', // gatsby-starter-default
  'hello world!', // Electron quick start
  'hello world',
]);

/** "Vite + React", "Vite + Vue + TS", "Vite + Svelte + TS": every create-vite template. */
const VITE_TEMPLATE = /^vite \+ [a-z]+(?: \+ [a-z]+)?$/;

/** Placeholders that editors and authoring tools put in, and titles left at "loading". */
const PLACEHOLDERS = new Set([
  'untitled',
  'untitled document',
  'untitled page',
  'untitled 1',
  'untitled-1',
  'document',
  'new document',
  'new page',
  'page title',
  'title',
  'title here',
  'your title here',
  'insert title here',
  'enter title here',
  'title goes here',
  'page title here',
  'loading',
  'loading...',
  'loading…',
]);

/** A web address: a scheme, `www.`, `localhost`, or a domain followed by a path. */
const URL_TITLE =
  /^(?:[a-z][a-z0-9+.-]*:\/\/\S+|www\.\S+|localhost(?::\d+)?(?:\/\S*)?|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?\/\S*)$/i;

/** A file name with a web page extension: `index.html`, `page.php`, `default.aspx`. */
const FILE_NAME_TITLE = /^[\w\-.~%]+\.(?:html?|xhtml|shtml|php\d?|aspx?|jsp|cfm|cgi)$/i;

/**
 * A template value that wasn't filled in: `{{title}}`, `{% block title %}`, `<%= title %>`,
 * `${title}`, `%PUBLIC_URL%`, `[object Object]`.
 */
const TEMPLATE_TOKEN =
  /\{\{[^}]*\}\}|\{%[^%]*%\}|<%[^%]*%>|\$\{[^}]*\}|%[A-Z][A-Z0-9_]*%|\[object [A-Za-z]+\]/;

/** Values a script writes when the title it meant to set is missing. */
const EMPTY_VALUES = new Set(['undefined', 'null', 'nan']);

/** Separators between the parts of a title: "Orders | Northwind", "Orders – Northwind". */
const SEPARATOR = /\s+[|\-–—:·•»/]\s+|\s*[|·•»]\s*/;

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Pure analysis for at/page-title-default: what is wrong with a title that exists but is a
 * default, a placeholder, a web address, a file name or an unfilled template value. Titles are
 * matched whole (after normalizing case and spaces), so real titles that contain these words,
 * such as "Document management software" or "Untitled Goose Game", pass. An empty title is
 * left to `static/document-title`.
 */
export function titleProblem(title: string): TitleProblem | undefined {
  const text = normalize(title);
  if (!text) return undefined;
  const lower = text.toLowerCase();
  const bare = lower.replace(/[\s.!…]+$/u, '');

  const token = TEMPLATE_TOKEN.exec(text);
  if (token) return { kind: 'template-token', matched: token[0] };
  const parts = text.split(SEPARATOR).map((p) => p.trim());
  const empty = parts.find((p) => EMPTY_VALUES.has(p.toLowerCase()));
  if (empty) return { kind: 'template-token', matched: empty };

  if (FRAMEWORK_DEFAULTS.has(lower) || FRAMEWORK_DEFAULTS.has(bare) || VITE_TEMPLATE.test(lower))
    return { kind: 'framework-default', matched: text };
  if (PLACEHOLDERS.has(lower) || PLACEHOLDERS.has(bare))
    return { kind: 'placeholder', matched: text };
  if (FILE_NAME_TITLE.test(text)) return { kind: 'file-name', matched: text };
  if (URL_TITLE.test(text)) return { kind: 'url', matched: text };
  return undefined;
}

/** How sure the rule is, by kind: framework defaults and unfilled tokens are the clearest. */
export function titleProblemConfidence(kind: TitleProblemKind): number {
  switch (kind) {
    case 'framework-default':
    case 'template-token':
      return 0.85;
    case 'placeholder':
      return 0.8;
    default:
      return 0.7;
  }
}

/** A short phrase for the message: what the title is. */
export function describeTitleProblem(p: TitleProblem): string {
  switch (p.kind) {
    case 'framework-default':
      return 'the default title a starter template ships with';
    case 'placeholder':
      return 'a placeholder, not a title';
    case 'url':
      return 'a web address, not a title';
    case 'file-name':
      return 'a file name, not a title';
    case 'template-token':
      return `a template value that was never filled in (${p.matched})`;
  }
}
