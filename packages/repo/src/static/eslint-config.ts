import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ESLint, Linter, Rule } from 'eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import vueA11y from 'eslint-plugin-vuejs-accessibility';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';
import { authPastePlugin } from './auth-paste/plugin.js';
import { contextChangePlugin } from './context-change/plugin.js';
import { imagesOfTextPlugin, type ImagesOfTextSettings } from './images-of-text/plugin.js';
import { inputPurposePlugin } from './input-purpose/plugin.js';
import { AMBIGUOUS_LINK_WORDS, withReadableLinkText } from './link-text/ambiguous.js';
import { pageLanguagePlugin, type PageLanguageSettings } from './page-language/plugin.js';
import { reactNativePlugin } from './react-native/plugin.js';
import { enabledRules, type LintPlugin } from './rule-map.js';

/**
 * Our own, fixed lint configuration. It is built from flat-config objects in code: the scanned
 * repo's eslint.config.*, .eslintrc*, package.json "eslintConfig" and inline comments are never
 * read, so a repo cannot add plugins, parsers or rules (which would run its code).
 */

/**
 * Options that differ from the plugin's recommended ones, to avoid flagging correct patterns.
 * vuejs-accessibility/label-has-for defaults to requiring BOTH nesting and for/id; either one
 * associates the label (WCAG 1.3.1 Technique H44), so we accept either.
 */
export const RULE_OPTION_OVERRIDES: Readonly<Record<string, unknown[]>> = {
  'vuejs-accessibility/label-has-for': [{ required: { some: ['nesting', 'id'] } }],
  // Off in the plugin's recommended set. We give it the runtime rule's generic phrases
  // (`at/link-text-generic`) next to the plugin's own defaults (link-text/ambiguous.ts).
  'jsx-a11y/anchor-ambiguous-text': [{ words: [...AMBIGUOUS_LINK_WORDS] }],
};

/**
 * jsx-a11y with `anchor-ambiguous-text` wrapped so hits whose link name or context source can't
 * show are dropped (link-text/ambiguous.ts). Every other rule is the plugin's own.
 */
const jsxA11yRules = (jsxA11y.rules ?? {}) as Record<string, Rule.RuleModule>;
const ambiguousText = jsxA11yRules['anchor-ambiguous-text'];
const jsxA11yPlugin: ESLint.Plugin = {
  ...jsxA11y,
  rules: {
    ...jsxA11yRules,
    ...(ambiguousText ? { 'anchor-ambiguous-text': withReadableLinkText(ambiguousText) } : {}),
  },
};

/** Recommended settings (options included) for the rules we enable from a plugin. */
function ruleSettings(
  plugin: LintPlugin,
  recommended: Partial<Linter.RulesRecord>,
  prefix: string = plugin,
): Linter.RulesRecord {
  return Object.fromEntries(
    enabledRules(plugin).map((id) => {
      const name = `${prefix}/${id.slice(plugin.length + 1)}`;
      const setting = recommended[name];
      const override = RULE_OPTION_OVERRIDES[id];
      // Keep the plugin's recommended options, but always as an error so every hit is reported.
      if (override) return [name, ['error', ...override]];
      return [name, Array.isArray(setting) ? ['error', ...setting.slice(1)] : 'error'];
    }),
  );
}

const jsxLanguageOptions: Linter.LanguageOptions = {
  ecmaVersion: 'latest',
  sourceType: 'module',
  // typescript-eslint's parser without `project`: no type information is needed for a11y rules,
  // and the repo's tsconfig is never loaded.
  parser: tseslint.parser as Linter.Parser,
  parserOptions: { ecmaFeatures: { jsx: true } },
};

/**
 * Our images-of-text rule, for the files of one template syntax. `images` carries the words each
 * SVG file in the repo draws (`svgTextFiles`), under its own settings key.
 */
function imagesOfTextConfig(
  name: string,
  files: string[],
  images: ImagesOfTextSettings,
  languageOptions?: Linter.LanguageOptions,
): Linter.Config {
  return {
    name: `clear-a11y/images-of-text-${name}`,
    files,
    plugins: { 'images-of-text': imagesOfTextPlugin },
    ...(languageOptions ? { languageOptions } : {}),
    settings: { 'clear-a11y-images': images },
    rules: ruleSettings('images-of-text', {}),
  };
}

/**
 * JSX/TSX (React, Preact, Next, CRA). `pageLanguage` says whether Next.js sets `lang` (i18n);
 * `images` holds the repo's SVG files that draw words.
 */
export function jsxConfig(
  pageLanguage: PageLanguageSettings = {},
  images: ImagesOfTextSettings = {},
): Linter.Config[] {
  return [
    {
      name: 'clear-a11y/jsx-a11y',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'jsx-a11y': jsxA11yPlugin },
      languageOptions: jsxLanguageOptions,
      rules: ruleSettings('jsx-a11y', jsxA11y.flatConfigs.recommended.rules ?? {}),
    },
    {
      name: 'clear-a11y/input-purpose-jsx',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'input-purpose': inputPurposePlugin },
      languageOptions: jsxLanguageOptions,
      rules: ruleSettings('input-purpose', {}),
    },
    {
      name: 'clear-a11y/page-language-jsx',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'page-language': pageLanguagePlugin },
      languageOptions: jsxLanguageOptions,
      settings: { 'clear-a11y': pageLanguage },
      // Only the rules the plugin defines: html-lang-hard-coded comes from a repo-wide pass
      // (page-language/sources.ts), not from a lint rule.
      rules: Object.fromEntries(
        Object.entries(ruleSettings('page-language', {})).filter(
          ([name]) => !!pageLanguagePlugin.rules?.[name.slice('page-language/'.length)],
        ),
      ),
    },
    {
      name: 'clear-a11y/context-change-jsx',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'context-change': contextChangePlugin },
      languageOptions: jsxLanguageOptions,
      rules: ruleSettings('context-change', {}),
    },
    {
      name: 'clear-a11y/auth-paste-jsx',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'auth-paste': authPastePlugin },
      languageOptions: jsxLanguageOptions,
      rules: ruleSettings('auth-paste', {}),
    },
    imagesOfTextConfig('jsx', ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'], images, jsxLanguageOptions),
  ];
}

/**
 * React Native components (Pressable, Touchable*, Image) with our own in-repo plugin. Added next to
 * jsxConfig for repos that depend on react-native; the files and parser are the same.
 */
export function reactNativeConfig(): Linter.Config[] {
  return [
    {
      name: 'clear-a11y/react-native',
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      plugins: { 'react-native': reactNativePlugin },
      languageOptions: jsxLanguageOptions,
      rules: ruleSettings('react-native', {}),
    },
  ];
}

const vueRecommended = (vueA11y.configs['flat/recommended'] as Linter.Config[]).reduce<
  Partial<Linter.RulesRecord>
>((acc, c) => ({ ...acc, ...c.rules }), {});

/** Vue single-file components. `images` holds the repo's SVG files that draw words. */
export function vueConfig(images: ImagesOfTextSettings = {}): Linter.Config[] {
  return [
    {
      name: 'clear-a11y/vuejs-accessibility',
      files: ['**/*.vue'],
      plugins: { 'vuejs-accessibility': vueA11y as unknown as ESLint.Plugin },
      languageOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        parser: vueParser as unknown as Linter.Parser,
        parserOptions: { parser: tseslint.parser, ecmaFeatures: { jsx: true } },
      },
      rules: ruleSettings('vuejs-accessibility', vueRecommended),
    },
    {
      name: 'clear-a11y/input-purpose-vue',
      files: ['**/*.vue'],
      plugins: { 'input-purpose': inputPurposePlugin },
      rules: ruleSettings('input-purpose', {}),
    },
    {
      name: 'clear-a11y/context-change-vue',
      files: ['**/*.vue'],
      plugins: { 'context-change': contextChangePlugin },
      rules: ruleSettings('context-change', {}),
    },
    {
      name: 'clear-a11y/auth-paste-vue',
      files: ['**/*.vue'],
      plugins: { 'auth-paste': authPastePlugin },
      rules: ruleSettings('auth-paste', {}),
    },
    imagesOfTextConfig('vue', ['**/*.vue'], images),
  ];
}

/** Angular template plugin loaded from the scanned repo (see `loadAngularPlugin`). */
export interface AngularPlugin {
  plugin: ESLint.Plugin;
  parser: Linter.Parser;
  /** Where they were loaded from (for the scan log). */
  from: string;
}

/**
 * Angular component templates (*.html). `images` holds the repo's SVG files that draw words. The
 * context-change and auth-paste rules don't run here: an Angular handler's code is in the component
 * class, in another file.
 */
export function angularConfig(
  ng: AngularPlugin,
  images: ImagesOfTextSettings = {},
): Linter.Config[] {
  const available = Object.keys(ng.plugin.rules ?? {});
  const rules = Object.fromEntries(
    Object.entries(ruleSettings('angular-template', {}, '@angular-eslint/template')).filter(
      ([name]) => available.includes(name.slice('@angular-eslint/template/'.length)),
    ),
  );
  return [
    {
      name: 'clear-a11y/angular-template',
      files: ['**/*.html'],
      plugins: { '@angular-eslint/template': ng.plugin },
      languageOptions: { parser: ng.parser },
      rules,
    },
    {
      name: 'clear-a11y/input-purpose-angular',
      files: ['**/*.html'],
      plugins: { 'input-purpose': inputPurposePlugin },
      languageOptions: { parser: ng.parser },
      rules: ruleSettings('input-purpose', {}),
    },
    imagesOfTextConfig('angular', ['**/*.html'], images, { parser: ng.parser }),
  ];
}

export type AngularLoadResult = { ok: true; value: AngularPlugin } | { ok: false; reason: string };

const unwrap = <T>(mod: unknown): T =>
  ((mod as { default?: unknown }).default ?? mod) as unknown as T;

/**
 * Loads @angular-eslint/eslint-plugin-template and @angular-eslint/template-parser from the
 * scanned repo's node_modules. This executes code installed in that repo, so callers only do it
 * when the user opted in (`repo.trustRepoPlugins`). Never throws: returns a reason instead.
 */
export async function loadAngularPlugin(root: string): Promise<AngularLoadResult> {
  const req = createRequire(join(root, 'package.json'));
  let pluginPath: string;
  let parserPath: string;
  try {
    pluginPath = req.resolve('@angular-eslint/eslint-plugin-template');
    parserPath = req.resolve('@angular-eslint/template-parser');
  } catch {
    return {
      ok: false,
      reason:
        "@angular-eslint/eslint-plugin-template and @angular-eslint/template-parser are not installed in the repo's node_modules",
    };
  }
  try {
    const plugin = unwrap<ESLint.Plugin>(await import(pathToFileURL(pluginPath).href));
    const parser = unwrap<Linter.Parser>(await import(pathToFileURL(parserPath).href));
    if (!plugin?.rules) return { ok: false, reason: `${pluginPath} does not export ESLint rules` };
    return { ok: true, value: { plugin, parser, from: pluginPath } };
  } catch (err) {
    return {
      ok: false,
      reason: `could not load the Angular template plugin: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
