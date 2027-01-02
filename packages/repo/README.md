# @clear-a11y/repo

Source-repo scanning for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): detects how a repo is built, lints its source with accessibility rules under a fixed, safe configuration, turns the results into canonical findings with file and line, maps runtime findings back to source, and provides the browser-free building blocks of the runtime layer (Storybook story index, dev-server planning and process management).

```sh
npm install @clear-a11y/repo
```

```ts
import { scanRepo } from '@clear-a11y/repo';

const { result, detection, notices } = await scanRepo({ path: './my-app' });
console.log(detection.frameworks, result.summary);
for (const f of result.findings)
  console.log(f.tier, f.ruleId, `${f.source?.file}:${f.source?.line}`);
```

`result` is a normal `ScanResult`, so every `@clear-a11y/reporter` format works unchanged (SARIF gets physical file locations). This `scanRepo` is the **static layer only**. For static + runtime (every Storybook story, or the dev server with `boot`), use `scanRepo` from `@clear-a11y/runner`, which is what `clear-a11y scan <path>` runs:

```ts
import { scanRepo } from '@clear-a11y/runner';

const { result, runtime } = await scanRepo({ path: './my-app', repo: { maxStories: 100 } });
console.log(runtime.mode, runtime.stories); // "storybook", 42
```

## What it scans

- **React, Preact, Next.js, CRA** (`.jsx`, `.tsx`, `.js`): `eslint-plugin-jsx-a11y` recommended rules, parsed with typescript-eslint's parser (no type information, no repo tsconfig).
- **Vue, Nuxt** (`.vue`): `eslint-plugin-vuejs-accessibility` recommended rules with `vue-eslint-parser`.
- **Angular** (`.html` templates): `@angular-eslint/eslint-plugin-template` accessibility rules, loaded from the repo's own `node_modules` only with `repo.trustRepoPlugins: true` (it runs repo code). Otherwise the report notes that templates were not linted.
- **Svelte, SvelteKit** (`.svelte`): the Svelte compiler's own accessibility warnings (Svelte 4 and 5), mapped to WCAG like the rules above. `svelte` is an **optional peer dependency**: install it next to Clear A11Y (`npm install --save-dev svelte`, any 4.x or 5.x) and `.svelte` files are linted; without it they are skipped with a notice. The compiler is imported from this package's own resolution, never from the scanned repo, and only analyses the text: the repo's `svelte.config.js` and preprocessors never run, `<!-- svelte-ignore -->` comments are ignored, and TypeScript scripts are read by Svelte 5 as written (for Svelte 4, with the types blanked out). The route-title and page-language passes below also read SvelteKit routes and `src/app.html`.
- **Page language (3.1.1)**: our own rules check `lang` on the page's root element where source sets it: HTML documents read as text in every repo (`index.html`, `public/index.html`, SvelteKit's `src/app.html` and whole documents in the source folders), Astro layouts, Next.js's `<Html>` from `next/document`, and invalid values on JSX `<html>`. Missing, empty (`lang=""`) and invalid (`en_US`, `english`) values are reported, with the tag to use in the fix when it can tell, and so are Nuxt's `htmlAttrs.lang` (in `nuxt.config` and `useHead`) and a Nuxt app that sets no `lang`. A repo-wide pass asks (`needs-review`) about a translated app (Next.js `i18n`, next-intl, react-intl, i18next, vue-i18n, Nuxt i18n, Paraglide, Astro `i18n` and others, or one message file per language) whose `lang` is written in as one language.
- **Input purpose (1.3.5)** in JSX, Vue and Angular templates (inline `template:` strings included, read without the Angular plugin): our own rules find personal-data fields with no `autocomplete` token, with `autocomplete="off"`, or with a token that names another purpose than the label, using engine-at's own decisions (`@clear-a11y/engine-at/input-purpose`). Library field components (`<TextField>`, `<TextInput>`, `<Input>`, Formik's `<Field>`) are read like an `<input>`.
- **Link text (2.4.4)** in JSX: jsx-a11y's `anchor-ambiguous-text`, with the generic phrases the runtime rules use (`GENERIC_LINK_PHRASES` in `@clear-a11y/core`: English, Spanish, French and German, all at once since source shows no `lang`), asks (`needs-review`) about a literal `<a>` whose whole text is "Read more", "Click here" or the like, with no words around it in its paragraph, list item or table cell. Links whose text or description partly comes from code or from `aria-labelledby`/`aria-describedby` are left alone.
- **Changes of context (3.2.1, 3.2.2)** in JSX, Vue and Angular templates: our own rules follow `onChange` and `onFocus` handlers (`@change`, `@focus`, Angular `(change)` and `(focus)` into the component class, with no Angular packages needed) into the file's functions, and into functions imported from the repo's own modules by a relative path (one module deep, read as text and never outside the repo), and report a `<select>`, checkbox or radio button that loads a page, opens a window or submits a form when its value changes (`needs-review`), and any element that does so on focus (`likely`).
- **Images of text (1.4.5)** in JSX, Vue and Angular templates: our own rule asks (`needs-review`) about `<img>` whose SVG file in the repo draws words, that is all a link, button or heading shows, whose alt is a printed sentence on a heading or button, or whose file name says it is text, using engine-at's markup signals (`@clear-a11y/engine-at/images-of-text`).
- **Paste blocked on sign-in fields (3.3.8)** in JSX and Vue templates: our own rule (`repo/auth-paste/paste-blocked`, `likely`) reports a password or one-time code field whose `onPaste` handler calls `preventDefault()`, or whose Vue `@paste` has `.prevent`, following the handler into the file's functions (F109). A handler that reads the pasted text to fill split code boxes, and handlers from props or other modules, are left alone.
- **Route titles (2.4.2)**: a repo-wide pass reads the routes of Next.js (App and Pages Router), React Router (route tables, framework mode and Remix route modules), Angular, Vue Router, Nuxt, SvelteKit and TanStack Router apps and asks (`needs-review`) about each route that nothing gives a page title. It follows the route's component and its imports, parent routes and layouts, and app-wide title code (an Angular `TitleStrategy`, a Vue Router `afterEach` hook) first. The same pass reports (`likely`) an HTML template that keeps a default title (`Vite App`, `Vite + React + TS`, `React App`, `Document`) when no code in the app sets another.

Only rules with a defensible WCAG mapping are enabled. Findings are `likely` by default (lint can't see runtime props), `violation` only when the source is unambiguous (for example a literal `<img>` with no alt and no spread props), and `needs-review` with a question for context-dependent rules such as autofocus. The full mapping and reasoning: [docs/repo-scanning.md](../../docs/repo-scanning.md).

## Runtime modes

| Mode            | Trigger                                                 | Repo code that runs                                               |
| --------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| Built Storybook | `storybook-static/` detected, or `repo.storybookStatic` | the built Storybook's JavaScript, inside the browser sandbox only |
| Local Storybook | `repo.storybookUrl` (`--storybook-url`), localhost only | none started by Clear A11Y                                        |
| Dev server      | `repo.boot: true` (`--boot`), **opt-in**                | the repo's dev script, as a child process on this machine         |
| None            | default without Storybook                               | none; the result explains how to enable runtime scanning          |

Clear A11Y never installs dependencies, never runs `storybook build` and never runs scripts other than the one dev script with `boot`. With `boot`, a missing `node_modules` stops the runtime layer with a clear message, the server binds to `127.0.0.1`, and its whole process tree is killed after the scan, on errors and timeouts, and when Clear A11Y exits or is interrupted.

## Safety model

The static layer never runs code or configuration from the scanned repo. Files are read as text and linted in memory with ESLint's `Linter` and a config built in code: the repo's `eslint.config.*`, `.eslintrc*`, tsconfig and inline `eslint-disable` comments are ignored, symbolic links are not followed, and scripts are never run. `.svelte` files go through the Svelte compiler installed next to Clear A11Y (the optional peer dependency), never one from the repo, with the repo's `svelte.config.js` and `svelte-ignore` comments ignored. The opt-in exceptions are `trustRepoPlugins` (Angular lint plugin) and `boot` (dev server); see the table above.

## Runtime → source mapping

```ts
import { mapFindingsToSource, sourceAttributesProbe } from '@clear-a11y/repo';

const mapped = await mapFindingsToSource(runtimeFindings, './my-app', {
  // Optional facts from the live page, e.g. via Playwright:
  hints: async (f) => ({
    attributes: await page.locator(f.target.selector).evaluate(sourceAttributesProbe),
  }),
});
```

Strategies: the `data-clear-a11y-src="src/Card.tsx:12"` attribute convention (also `data-source-file`/`data-source-line` and react-dev-inspector's attributes), React dev-build debug info, then a literal search for unique ids, test ids, classes and text with a confidence score. `source` is only set at confidence 0.8 or higher; we never guess. Story findings without a match fall back to the story's own file and export line.

Findings whose evidence names the CSS rule responsible (engine-keyboard's `focusStyleRules`, engine-visual's `colorRule.sheet` and `cause[].sheet`) also get `evidence.data.cssSource` (`file`, `line`, `via`) when that rule is found in the repo: the dev server serves the repo file as it is (checked line by line), or the style sheet's source map points at the original file. Only the page's own local server is read, redirects aren't followed and sizes are bounded. When the element itself can't be located, the stylesheet line becomes the finding's `source` (strategy `css-rule`); an existing `source` is never replaced. See [Repo scanning](../../docs/repo-scanning.md#css-rules-the-stylesheet-line).

Contrast findings (`static/color-contrast` and engine-visual's contrast rules) whose failing color is the color of a design token in the repo also get `evidence.data.designTokens` and a sentence in their fix: "The text color #777777 comes from the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676." Tokens are CSS custom properties, Sass variables and W3C Design Tokens JSON files; aliases are followed and colors are compared exactly. The token the CSS rule references (`var(--name)`) wins; otherwise every token with the same color is listed (at most five). Pass `designTokens: false` to turn it off. See [Repo scanning](../../docs/repo-scanning.md#design-tokens-the-token-behind-a-failing-color).

`linkHandlerSources(findings)` runs after the mapping on a repo scan's static and runtime findings together. A runtime 3.2.1 or 3.2.2 finding (`keyboard/context-change-on-focus`, `states/context-change-on-input`) on the same element as `repo/context-change/on-focus` or `on-input` takes the handler's file and line as its `source`, and the repo finding is folded into it. See [Repo scanning](../../docs/repo-scanning.md#changes-of-context-the-handler-line).

## API

| Export                                                                  | Purpose                                                                           |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `scanRepo(options)`                                                     | Static layer: detect + lint + normalize into `{ result, detection, notices }`.    |
| `detectRepo(path)` / `detectFromInput()`                                | Package manager, frameworks, Storybook, TypeScript, source folders, linters.      |
| `listSourceFiles(root, dirs, options)`                                  | Safe file walk (skips build output, tests, stories, symlinks, large files).       |
| `lintRepo()` / `lintSource()`                                           | The lint layer, on disk or in memory.                                             |
| `lintSvelteSource()`, `loadSvelteCompiler()`                            | Svelte compiler warnings for one `.svelte` file; load the optional peer `svelte`. |
| `toFindings()` / `RULE_MAP`                                             | Normalization and the WCAG/tier map.                                              |
| `mapFindingsToSource()`                                                 | Runtime → source mapping.                                                         |
| `linkHandlerSources()`, `matchHandler()`                                | Runtime 3.2.1/3.2.2 findings → the handler line the repo rules found.             |
| `cssRuleRefOf()`, `createCssSourceResolver()`                           | A finding's CSS rule (style sheet URL and line) → a repo stylesheet and line.     |
| `loadDesignTokens()`, `createDesignTokenLoader()`, `withDesignTokens()` | A contrast finding's failing color → the repo's design tokens with that color.    |
| `sourceAttributesProbe`, `reactDebugSourceProbe`                        | Page-side helpers for Playwright's `evaluate`.                                    |
| `chooseRuntime(detection, config)`                                      | Which runtime layer applies (Storybook URL, built Storybook, dev server, none).   |
| `parseStoryIndex()`, `selectStories()`, `storyIframeUrl()`              | Storybook `index.json` (v3 to v5), filtering and caps, preview iframe URLs.       |
| `readStaticStoryIndex()`, `fetchStoryIndex()`, `isLocalUrl()`           | Load the index from `storybook-static/` or a localhost Storybook.                 |
| `detectFramework()`, `buildDevCommand()`                                | Dev-server framework and the `<pm> run <script>` command with port and env.       |
| `planDevServer()`, `startDevServer()`                                   | Plan (reads package.json, checks `node_modules`) and start with readiness wait.   |
| `spawnManaged()`, `killTree()`, `waitForReady()`                        | Child process in its own group, tree kill, readiness polling.                     |

Docs: [Repo scanning](../../docs/repo-scanning.md).

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (repo scanning guide, lint rule reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/repo
