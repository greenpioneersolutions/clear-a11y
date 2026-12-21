import type { AstNode } from '../element.js';
import {
  calleeName,
  keyName,
  position,
  propertyValue,
  snippetOf,
  stringValue,
  walk,
} from '../page-title/ast.js';
import { isValidLanguageTag } from './html-lang.js';

/**
 * Pure helpers for the page language in app source (3.1.1, #209 item 4): which languages an app is
 * set up for (its i18n config, its locale message files), and where it writes `lang` for `<html>`
 * (JSX `<html lang>`, Next.js `<Html lang>`, `htmlAttrs.lang` in `nuxt.config` or `useHead`).
 * Works on parsed ASTs and file paths; reads nothing.
 */

/** Packages that translate an app: a locale list in a file of a package using one is an app's. */
export const I18N_PACKAGES: readonly string[] = [
  'next-intl',
  'next-i18next',
  'react-intl',
  'react-i18next',
  'i18next',
  'vue-i18n',
  '@nuxtjs/i18n',
  '@ngx-translate/core',
  '@jsverse/transloco',
  '@ngneat/transloco',
  '@lingui/core',
  '@lingui/react',
  'svelte-i18n',
  'sveltekit-i18n',
  'typesafe-i18n',
  '@inlang/paraglide-js',
  '@inlang/paraglide-sveltekit',
  'astro-i18next',
  '@astrolicious/i18n',
];

/** Object keys and variable names that hold an app's locale list. */
const LOCALE_KEYS = new Set([
  'locales',
  'supportedlngs',
  'availablelangs',
  'availablelocales',
  'supportedlocales',
  'supported_locales',
  'available_locales',
]);

/** Folders that hold one message file (or folder) per locale: `messages/en.json`, `locales/de/`. */
const LOCALE_DIRS = new Set([
  'locales',
  'locale',
  'lang',
  'langs',
  'i18n',
  'translations',
  'messages',
  'l10n',
]);

/** Message file extensions in a locale folder. */
const MESSAGE_EXTENSIONS = new Set(['json', 'yml', 'yaml', 'po', 'ts', 'js', 'mjs']);

/** Where an app's locale list was found. */
export interface LocaleList {
  /** Language tags as written, valid ones only, in order, without repeats. */
  locales: string[];
  /** Repo-relative file (or folder, for message files) the list comes from. */
  source: string;
}

/** Distinct primary languages of `tags`: `en-US` and `en-GB` are one language. */
export function distinctLanguages(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const primary = (t.split(/[-_]/)[0] ?? '').toLowerCase();
    if (primary && !out.includes(primary)) out.push(primary);
  }
  return out;
}

/** `x as const`, `x satisfies T`, `<T>x` and `(x)!` unwrapped. */
function unwrap(node: AstNode | undefined | null): AstNode | undefined {
  let n = node ?? undefined;
  while (
    n &&
    (n.type === 'TSAsExpression' ||
      n.type === 'TSSatisfiesExpression' ||
      n.type === 'TSTypeAssertion' ||
      n.type === 'TSNonNullExpression')
  )
    n = n.expression as AstNode | undefined;
  return n;
}

/** A locale entry: `'de'`, or an object naming one (`{ code: 'de', file: 'de.json' }`). */
function localeOf(node: AstNode | undefined): string | undefined {
  const n = unwrap(node);
  if (!n) return undefined;
  const direct = stringValue(n);
  if (direct !== undefined) return direct;
  if (n.type === 'ObjectExpression')
    for (const key of ['code', 'iso', 'language', 'locale'])
      if (propertyValue(n, key)) {
        const v = stringValue(propertyValue(n, key));
        if (v !== undefined) return v;
      }
  return undefined;
}

/** The valid language tags in an array literal, without repeats. */
function tagsOfArray(node: AstNode | undefined): string[] {
  const n = unwrap(node);
  if (n?.type !== 'ArrayExpression') return [];
  const out: string[] = [];
  for (const el of (n.elements ?? []) as Array<AstNode | null>) {
    const tag = localeOf(el ?? undefined);
    if (tag !== undefined && isValidLanguageTag(tag) && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/** Top-level `const NAME = [...]` arrays, so `{ locales }` and `locales: LOCALES` resolve. */
function constArrays(program: AstNode): Map<string, AstNode> {
  const out = new Map<string, AstNode>();
  walk(program, (n) => {
    if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier') {
      const init = unwrap(n.init as AstNode | undefined);
      if (init?.type === 'ArrayExpression') out.set(String(n.id.name), init);
    }
    return true;
  });
  return out;
}

/**
 * Pure: the locale lists written in one parsed file. Recognizes `locales: [...]` (Next.js `i18n`,
 * next-intl `defineRouting` and `createMiddleware`, Nuxt i18n, Lingui), i18next `supportedLngs`,
 * Transloco `availableLangs`, ngx-translate `addLangs([...])`, the keys of vue-i18n's
 * `createI18n({ messages })`, and constants named like a locale list (`const LOCALES = [...]`).
 * Only lists with two or more valid language tags are returned.
 */
export function localeListsIn(program: AstNode, file: string): LocaleList[] {
  const arrays = constArrays(program);
  const resolve = (node: AstNode | undefined) => {
    const n = unwrap(node);
    return n?.type === 'Identifier' ? arrays.get(String(n.name)) : n;
  };
  const found: string[][] = [];
  walk(program, (n) => {
    if (n.type === 'Property') {
      const key = keyName(n)?.toLowerCase();
      if (key && LOCALE_KEYS.has(key)) {
        // `{ locales }` shorthand: the value is the identifier of the same name.
        found.push(tagsOfArray(resolve(n.value as AstNode)));
      }
    } else if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier') {
      if (LOCALE_KEYS.has(String(n.id.name).toLowerCase()))
        found.push(tagsOfArray(n.init as AstNode));
    } else if (n.type === 'CallExpression') {
      const name = calleeName(n);
      const args = (n.arguments ?? []) as AstNode[];
      if (name === 'addLangs') found.push(tagsOfArray(resolve(args[0])));
      if (name === 'createI18n') {
        const options = unwrap(args[0]);
        const messages =
          options?.type === 'ObjectExpression'
            ? unwrap(propertyValue(options, 'messages'))
            : undefined;
        if (messages?.type === 'ObjectExpression') {
          const keys: string[] = [];
          for (const p of (messages.properties ?? []) as AstNode[]) {
            const k = keyName(p);
            if (k !== undefined && isValidLanguageTag(k) && !keys.includes(k)) keys.push(k);
          }
          found.push(keys);
        }
      }
    }
    return true;
  });
  return found
    .filter((tags) => distinctLanguages(tags).length >= 2)
    .map((locales) => ({ locales, source: file }));
}

/**
 * Pure: locale lists from message files, grouped by folder. `messages/en.json` and
 * `messages/de.json`, or `public/locales/en/common.json` and `public/locales/fr/common.json`, give
 * one list per folder with two or more languages. `files` are repo-relative paths.
 */
export function localeListsFromPaths(files: readonly string[]): LocaleList[] {
  const byDir = new Map<string, string[]>();
  for (const file of files) {
    const parts = file.split('/');
    // The deepest locale folder whose next segment is a language tag.
    for (let i = parts.length - 2; i >= 0; i--) {
      if (!LOCALE_DIRS.has((parts[i] ?? '').toLowerCase())) continue;
      const next = parts[i + 1] ?? '';
      const isFile = i + 1 === parts.length - 1;
      let tag: string | undefined;
      if (isFile) {
        const dot = next.lastIndexOf('.');
        if (dot > 0 && MESSAGE_EXTENSIONS.has(next.slice(dot + 1).toLowerCase()))
          tag = next.slice(0, dot);
      } else tag = next;
      if (tag === undefined || !isValidLanguageTag(tag)) continue;
      const dir = parts.slice(0, i + 1).join('/');
      const list = byDir.get(dir) ?? [];
      if (!list.includes(tag)) list.push(tag);
      byDir.set(dir, list);
      break;
    }
  }
  return [...byDir]
    .filter(([, tags]) => distinctLanguages(tags).length >= 2)
    .map(([dir, locales]) => ({ locales: locales.sort(), source: `${dir}/` }));
}

/** One place source writes `lang` for the document's `<html>` element. */
export interface LangSetting {
  /** `<html>` / `<Html>` in JSX, or `htmlAttrs` in a head config (`nuxt.config`, `useHead`). */
  where: '<html>' | '<Html>' | 'htmlAttrs';
  /** The literal value, or null when it is computed (`lang={locale}`, `lang: locale.value`). */
  value: string | null;
  line: number;
  column: number;
  snippet: string;
}

/** Local names bound to `Html` from `next/document` (`import { Html } from 'next/document'`). */
function nextHtmlNames(program: AstNode): Set<string> {
  const out = new Set<string>();
  for (const stmt of (program.body ?? []) as AstNode[]) {
    if (stmt.type !== 'ImportDeclaration' || stmt.source?.value !== 'next/document') continue;
    for (const spec of (stmt.specifiers ?? []) as AstNode[])
      if (spec.type === 'ImportSpecifier' && spec.imported?.name === 'Html' && spec.local?.name)
        out.add(String(spec.local.name));
  }
  return out;
}

/** A JSX attribute value: its literal text, or null when computed. */
function jsxLiteral(value: AstNode | null | undefined): string | null {
  if (!value) return '';
  if (value.type === 'Literal' && typeof value.value === 'string') return value.value;
  if (value.type === 'JSXExpressionContainer') {
    const s = stringValue(value.expression as AstNode);
    if (s !== undefined) return s;
  }
  return null;
}

/**
 * Pure: where one parsed file writes `lang` for `<html>`: JSX `<html lang>`, `<Html lang>` from
 * `next/document`, and `htmlAttrs: { lang }` objects (Nuxt's `app.head`, Nuxt 2's `head`,
 * `useHead`, `useServerHead`). An element or `htmlAttrs` with spread props and no `lang` counts as
 * computed: the spread may set it.
 */
export function langSettingsIn(program: AstNode, code: string): LangSetting[] {
  const htmlNames = nextHtmlNames(program);
  const out: LangSetting[] = [];
  walk(program, (n) => {
    if (n.type === 'JSXOpeningElement' && n.name?.type === 'JSXIdentifier') {
      const name = String(n.name.name);
      const where = name === 'html' ? '<html>' : htmlNames.has(name) ? '<Html>' : undefined;
      if (!where) return true;
      const attrs = (n.attributes ?? []) as AstNode[];
      const lang = attrs.find(
        (a) =>
          a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'lang',
      );
      const spread = attrs.some((a) => a.type === 'JSXSpreadAttribute');
      if (lang || spread)
        out.push({
          where,
          value: lang ? jsxLiteral(lang.value as AstNode | null) : null,
          ...position(lang ?? n),
          snippet: snippetOf(code, n),
        });
    } else if (n.type === 'Property' && keyName(n) === 'htmlAttrs') {
      const attrs = unwrap(n.value as AstNode);
      if (attrs?.type !== 'ObjectExpression') {
        out.push({ where: 'htmlAttrs', value: null, ...position(n), snippet: snippetOf(code, n) });
        return true;
      }
      const prop = ((attrs.properties ?? []) as AstNode[]).find((p) => keyName(p) === 'lang');
      const spread = ((attrs.properties ?? []) as AstNode[]).some(
        (p) => p.type === 'SpreadElement',
      );
      if (prop || spread) {
        const literal = prop ? stringValue(unwrap(prop.value as AstNode)) : undefined;
        out.push({
          where: 'htmlAttrs',
          value: literal ?? null,
          ...position(prop ?? n),
          snippet: snippetOf(code, prop ?? n),
        });
      }
    }
    return true;
  });
  return out;
}

/**
 * Text that sets `lang` while the app runs: `document.documentElement.lang = locale`,
 * `setAttribute('lang', …)` on the root element, @nuxtjs/i18n's `useLocaleHead`, react-helmet's
 * `htmlAttributes`. Plain substrings, no regular expressions over the file.
 */
const RUNTIME_SETTERS = [
  'documentElement.lang',
  'documentElement.setAttribute(',
  "setAttribute('lang'",
  'setAttribute("lang"',
  'setAttribute(`lang`',
  "querySelector('html')",
  'querySelector("html")',
  "getElementsByTagName('html')",
  'getElementsByTagName("html")',
  'useLocaleHead',
  'htmlAttributes',
];

/**
 * True when source text sets the root element's `lang` at run time, or rewrites it on the server:
 * a SvelteKit `handle` hook whose `transformPageChunk` touches `lang` (`html.replace('%lang%', …)`).
 */
export function setsLangAtRuntime(code: string): boolean {
  if (code.includes('transformPageChunk') && code.includes('lang')) return true;
  return RUNTIME_SETTERS.some((s) => code.includes(s));
}
