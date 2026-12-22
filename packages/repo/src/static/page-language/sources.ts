import { posix } from 'node:path';
import type { RepoConfig } from '../../config.js';
import type { RepoDetection } from '../../detect/detect-repo.js';
import { globToRegExp, listSourceFiles, DEFAULT_EXCLUDES } from '../../detect/files.js';
import type { ElementInfo } from '../element.js';
import type { LintMessage } from '../lint.js';
import { calleeName, parseSource, position, SCRIPT_EXTENSIONS, walk } from '../page-title/ast.js';
import { insideDirs, readDependencies } from '../page-title/check.js';
import { isValidLanguageTag, judgeHtmlLang, problemMessage } from './html-lang.js';
import {
  distinctLanguages,
  I18N_PACKAGES,
  langSettingsIn,
  localeListsFromPaths,
  localeListsIn,
  setsLangAtRuntime,
  type LangSetting,
  type LocaleList,
} from './locales.js';
import {
  HARD_CODED_RULE,
  hardCodedMessage,
  nuxtMissingMessage,
  type ShellFramework,
} from './message.js';
import {
  astroTemplate,
  ENTRY_DOCUMENTS,
  findDocumentShell,
  langInputOf,
  PAGE_LANGUAGE_RULES,
  positionAt,
  readSmall,
} from './templates.js';

/**
 * The page language in app source beyond one file (3.1.1, #209 item 4): a repo-wide pass next to
 * the lint layer, because the question spans files (the i18n config in one, `<html lang>` in
 * another).
 *
 * - `page-language/html-lang-hard-coded` (`needs-review`): the app is set up for two or more
 *   languages, but `<html lang>` is written in as one of them, and nothing in source sets it from
 *   the active locale.
 * - Nuxt and unhead: `htmlAttrs.lang` in `nuxt.config` (`app.head`, Nuxt 2's `head`) and in
 *   `useHead` calls joins the existing `html-lang-empty` and `html-lang-invalid` checks, and a Nuxt
 *   app that sets no `lang` anywhere gets `html-lang-missing`. These stay `likely`: a module or
 *   layer the scan can't see may set `lang`.
 * - SvelteKit and Astro: the `lang` written in SvelteKit's `src/app.html` (the shell of every page)
 *   and in Astro layouts (`.astro` files with an `<html>` tag) joins the hard-coded check, and Astro's
 *   own `i18n.locales` in `astro.config` counts as a locale list.
 *
 * Reads files as text and parses them in memory; never runs repo code.
 */

const NEXT_CONFIG = /^next\.config\.(js|mjs|cjs|ts|mts)$/;
const NUXT_CONFIG = /^nuxt\.config\.(js|mjs|ts|mts)$/;
const ASTRO_CONFIG = /^astro\.config\.(js|mjs|cjs|ts|mts)$/;

/** Text that hints a file holds a locale list, so only those files are parsed for one. */
const LIST_HINTS = ['locales', 'Lngs', 'Langs', 'Locales', 'LOCALES', 'createI18n', 'addLangs'];

/** Words in a Nuxt config that name a module that may set `lang` (@nuxtjs/i18n, @nuxtjs/seo). */
const NUXT_LANG_MODULES = ['i18n', 'seo', 'site-config'];

/** What the pass reads. `analyzePageLanguageSources` never touches the disk. */
export interface PageLanguageSource {
  /**
   * Repo-relative POSIX paths: script files, locale message files, entry HTML documents and
   * config files. Paths that don't exist are allowed (`read` returns undefined).
   */
  files: readonly string[];
  read(file: string): Promise<string | undefined>;
  /** Package directories ("." for the root) and the names of their dependencies. */
  packages: ReadonlyArray<{ dir: string; dependencies: ReadonlySet<string> }>;
  /** Files findings may be reported in (default: all). */
  reportable?: (file: string) => boolean;
}

export interface PageLanguageResult {
  messages: LintMessage[];
  /** Files with a finding, repo-relative and sorted. */
  files: string[];
}

/** A `lang` setting and the file it is in. */
type Placed = LangSetting & {
  file: string;
  /** In an HTML document, not JSX. */ document?: boolean;
  /** A document shell that serves every locale (SvelteKit's app.html, an Astro layout). */
  framework?: ShellFramework;
};

const extension = (file: string) => file.slice(file.lastIndexOf('.') + 1).toLowerCase();
const isScript = (file: string) => SCRIPT_EXTENSIONS.includes(extension(file));

function elementFor(s: Placed): ElementInfo {
  return {
    tag: s.where === '<Html>' ? 'Html' : 'html',
    attributes: s.value === null ? {} : { lang: s.value },
    hasSpread: false,
    // Only a literal <html> is an element; htmlAttrs is a config object.
    isDomElement: s.where === '<html>',
    ...(s.where === 'htmlAttrs'
      ? {}
      : { syntax: s.document ? ('html' as const) : ('jsx' as const) }),
  };
}

/** Where `defineNuxtConfig(...)` starts, else the top of the file. */
function nuxtConfigPosition(file: string, code: string): { line: number; column: number } {
  const ast = parseSource(file, code);
  let pos = { line: 1, column: 1 };
  let found = false;
  if (ast)
    walk(ast, (n) => {
      if (found) return false;
      if (n.type === 'CallExpression' && calleeName(n) === 'defineNuxtConfig') {
        pos = position(n);
        found = true;
        return false;
      }
      return true;
    });
  return pos;
}

class Packages {
  private readonly dirs: string[];
  constructor(dirs: readonly string[]) {
    this.dirs = [...dirs].sort((a, b) => b.length - a.length);
  }
  /** The deepest package directory containing `file`. */
  of(file: string): string {
    return this.dirs.find((d) => d === '.' || file.startsWith(`${d}/`)) ?? '.';
  }
}

/** The path of `file` inside package `dir`. */
const relTo = (dir: string, file: string) => (dir === '.' ? file : file.slice(dir.length + 1));

/** The page-language pass over source given in memory. Never touches the disk. */
export async function analyzePageLanguageSources(
  src: PageLanguageSource,
): Promise<PageLanguageResult> {
  const pkgs = new Packages(src.packages.map((p) => p.dir));
  const messages: LintMessage[] = [];
  const read = (f: string) => src.read(f).catch(() => undefined);

  for (const pkg of src.packages) {
    const files = src.files.filter((f) => pkgs.of(f) === pkg.dir);
    const deps = pkg.dependencies;
    const usesI18n = I18N_PACKAGES.some((p) => deps.has(p));
    const isNuxt =
      deps.has('nuxt') ||
      deps.has('nuxt3') ||
      files.some((f) => NUXT_CONFIG.test(relTo(pkg.dir, f)));

    // Angular's own i18n: `ng build --localize` writes each locale's lang into index.html.
    const angular = await read(pkg.dir === '.' ? 'angular.json' : `${pkg.dir}/angular.json`);
    const angularLocalized =
      !!angular && (angular.includes('"localize"') || angular.includes('"i18n"'));

    const lists: LocaleList[] = [];
    const settings: Placed[] = [];
    let runtime = false;
    let htmlComponent = false;
    let nuxtConfig: { file: string; code: string } | undefined;

    for (const file of files) {
      const ext = extension(file);
      if (ext === 'svelte' || ext === 'astro') {
        // Components the script parser can't read: look for runtime setters, and for an Astro
        // layout's <html lang>.
        const code = await read(file);
        if (code === undefined) continue;
        if (setsLangAtRuntime(code)) runtime = true;
        if (ext === 'astro') {
          const template = astroTemplate(code);
          const shell = findDocumentShell(template);
          if (!shell?.hasTag) continue;
          const { lang } = langInputOf(shell);
          if (lang !== undefined)
            settings.push({
              where: '<html>',
              value: lang,
              ...positionAt(template, shell.offset),
              snippet: shell.snippet,
              file,
              document: true,
              framework: 'astro',
            });
        }
        continue;
      }
      if (!isScript(file)) continue;
      const code = await read(file);
      if (code === undefined) continue;
      const rel = relTo(pkg.dir, file);
      const config = NEXT_CONFIG.test(rel) || NUXT_CONFIG.test(rel) || ASTRO_CONFIG.test(rel);
      if (NUXT_CONFIG.test(rel) && !nuxtConfig) nuxtConfig = { file, code };
      if (setsLangAtRuntime(code)) runtime = true;
      // Nuxt's <Html lang> component in a template.
      if (file.endsWith('.vue') && code.includes('<Html')) htmlComponent = true;
      const mayList = config || (usesI18n && LIST_HINTS.some((h) => code.includes(h)));
      const maySet = code.includes('htmlAttrs') || code.includes('<html') || code.includes('<Html');
      if (!mayList && !maySet) continue;
      const ast = parseSource(file, code);
      if (!ast) continue;
      if (mayList) lists.push(...localeListsIn(ast, file));
      if (maySet) for (const s of langSettingsIn(ast, code)) settings.push({ ...s, file });
    }
    if (usesI18n) lists.push(...localeListsFromPaths(files));

    // Entry HTML documents (index.html of Vite, Vue CLI, Create React App, Angular).
    for (const file of files) {
      if (!ENTRY_DOCUMENTS.includes(relTo(pkg.dir, file))) continue;
      const code = await read(file);
      const shell = code === undefined ? null : findDocumentShell(code);
      if (!code || !shell?.hasTag) continue;
      // An inline script that sets lang while the page runs.
      if (setsLangAtRuntime(code)) runtime = true;
      const { lang } = langInputOf(shell);
      if (lang === undefined) continue;
      const kit = relTo(pkg.dir, file) === 'src/app.html' && deps.has('@sveltejs/kit');
      settings.push({
        where: '<html>',
        value: lang,
        ...positionAt(code, shell.offset),
        snippet: shell.snippet,
        file,
        document: true,
        ...(kit ? { framework: 'sveltekit' as const } : {}),
      });
    }

    // htmlAttrs.lang written as an empty or invalid value: the html-lang checks, on head config.
    for (const s of settings) {
      if (s.where !== 'htmlAttrs' || s.value === null) continue;
      const problem = judgeHtmlLang({ lang: s.value, dynamic: false });
      if (!problem || problem.kind === 'missing') continue;
      messages.push({
        file: s.file,
        lintRuleId: PAGE_LANGUAGE_RULES[problem.kind],
        line: s.line,
        column: s.column,
        message: problemMessage(problem, 'html', `htmlAttrs in ${posix.basename(s.file)}`),
        element: elementFor(s),
        snippet: s.snippet,
      });
    }

    // A Nuxt app that sets lang nowhere: no htmlAttrs, no <Html lang>, no runtime setter, and no
    // module in its config that may set one.
    if (isNuxt && nuxtConfig && !runtime && !htmlComponent) {
      const lower = nuxtConfig.code.toLowerCase();
      const anyHtmlAttrs = settings.some((s) => s.where === 'htmlAttrs');
      const appHtml = await read(pkg.dir === '.' ? 'app.html' : `${pkg.dir}/app.html`);
      if (!anyHtmlAttrs && !appHtml && !NUXT_LANG_MODULES.some((m) => lower.includes(m)))
        messages.push({
          file: nuxtConfig.file,
          lintRuleId: PAGE_LANGUAGE_RULES.missing,
          ...nuxtConfigPosition(nuxtConfig.file, nuxtConfig.code),
          message: nuxtMissingMessage(nuxtConfig.file),
        });
    }

    // The hard-coded check: two or more languages configured, one written in.
    const best = lists.reduce<LocaleList | undefined>(
      (a, b) =>
        !a || distinctLanguages(b.locales).length > distinctLanguages(a.locales).length ? b : a,
      undefined,
    );
    if (!best || runtime || angularLocalized) continue;
    // Somewhere source sets lang from data (`lang={locale}`): that is where the locale goes.
    if (settings.some((s) => s.value === null)) continue;
    for (const s of settings) {
      if (!s.value || !isValidLanguageTag(s.value)) continue;
      messages.push({
        file: s.file,
        lintRuleId: HARD_CODED_RULE,
        line: s.line,
        column: s.column,
        message: hardCodedMessage(s.where, s.value, best, s.framework),
        element: elementFor(s),
        snippet: s.snippet,
      });
    }
  }

  const keep = src.reportable ?? (() => true);
  const kept = messages
    .filter((m) => keep(m.file))
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
  return { messages: kept, files: [...new Set(kept.map((m) => m.file))].sort() };
}

/** Folders per package read besides the source folders: locale messages and Nuxt's own folders. */
const EXTRA_DIRS = [
  'messages',
  'locales',
  'lang',
  'i18n',
  'translations',
  'public/locales',
  'layouts',
  'plugins',
  'composables',
];

/** Files per package read besides the source folders, when they exist. */
const ROOT_FILES = [
  'next.config.js',
  'next.config.mjs',
  'next.config.cjs',
  'next.config.ts',
  'next.config.mts',
  'nuxt.config.ts',
  'nuxt.config.js',
  'nuxt.config.mjs',
  'nuxt.config.mts',
  'app.vue',
  'error.vue',
  'middleware.ts',
  'middleware.js',
  'i18n.ts',
  'i18n.js',
  'i18n.config.ts',
  'i18n.config.js',
  'next-i18next.config.js',
  'next-i18next.config.mjs',
  'lingui.config.js',
  'lingui.config.ts',
  'astro.config.mjs',
  'astro.config.ts',
  'astro.config.js',
  'astro.config.mts',
  ...ENTRY_DOCUMENTS,
];

const join2 = (dir: string, name: string) => (dir === '.' ? name : `${dir}/${name}`);

/**
 * Runs the page-language pass on a repo on disk. Lists the source folders (and each package's
 * locale and Nuxt folders) with the lint layer's excludes and `repo.maxFiles`, reads files of at
 * most `repo.maxFileBytes`, and never runs repo code. A narrowed scan (`repo.include`) still reads
 * the detected folders, so the i18n config outside the included folder counts; it only reports
 * inside the included folders.
 */
export async function checkPageLanguageSources(
  root: string,
  detection: RepoDetection,
  config: RepoConfig,
): Promise<PageLanguageResult> {
  const include = config.include;
  const dirs = [
    ...new Set([
      ...detection.sourceDirs,
      ...(include ?? []),
      ...detection.packages.flatMap((p) => EXTRA_DIRS.map((d) => join2(p, d))),
    ]),
  ];
  const listed = await listSourceFiles(root, dirs, {
    extensions: [...SCRIPT_EXTENSIONS, 'svelte', 'astro', 'json', 'yml', 'yaml', 'po'],
    exclude: config.exclude,
    maxFiles: config.maxFiles,
    // Locale message files are only listed, never read: their size doesn't matter.
    maxFileBytes: Number.MAX_SAFE_INTEGER,
  });
  const files = new Set(listed.files);
  const excludes = [...DEFAULT_EXCLUDES, ...config.exclude].map(globToRegExp);
  for (const dir of detection.packages)
    for (const name of ROOT_FILES) {
      const rel = join2(dir, name);
      if (!excludes.some((re) => re.test(rel))) files.add(rel);
    }
  const packages = await Promise.all(
    detection.packages.map(async (dir) => ({
      dir,
      dependencies: await readDependencies(root, dir),
    })),
  );
  return analyzePageLanguageSources({
    files: [...files].sort(),
    packages,
    read: (file) => readSmall(root, file, config.maxFileBytes),
    ...(include ? { reportable: (file: string) => insideDirs(file, include) } : {}),
  });
}
