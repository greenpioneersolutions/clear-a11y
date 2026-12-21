---
title: Page language in source (3.1.1)
engine: repo-eslint
wcag: [3.1.1]
---

# Page language in source (3.1.1)

**Rules:** `repo/page-language/html-lang-missing` (`likely`), `repo/page-language/html-lang-empty` (`likely`, `violation` on a literal `<html>`), `repo/page-language/html-lang-invalid` (`likely`, `violation` on a literal `<html>`), `repo/page-language/html-lang-hard-coded` (`needs-review`) · **WCAG:** 3.1.1 · **Engine:** `repo-eslint` (repo scans of every kind)

## What it catches

The page's language is set once, in the template or layout that renders `<html>`. A mistake there applies to every page of the app. These rules read the places that template lives in source, with exact file and line:

- **`html-lang-missing`**: an HTML document whose `<html>` has no `lang`, or that has a doctype and no `<html>` tag at all; and Next.js's `<Html>` (imported from `next/document`, in `pages/_document.tsx`) with no `lang`.
- **`html-lang-empty`**: `lang=""` on an HTML document's `<html>`, on `<Html>`, or in `htmlAttrs`. An empty `lang` says the language is unknown.
- **`html-lang-missing`** in a Nuxt app: no `lang` set anywhere. Nuxt renders `<html>` with no `lang` unless `app.head.htmlAttrs.lang` in `nuxt.config`, a `useHead({ htmlAttrs: { lang } })` call or a module sets one.
- **`html-lang-invalid`**: a literal `lang` that isn't a valid language tag (BCP 47), on an HTML document's `<html>`, on `<Html>`, on JSX `<html>`, or in `htmlAttrs` (`nuxt.config` and `useHead`). The tag must be well formed (`Intl.getCanonicalLocales`) and its first part must name a language: two letters the runtime knows (ISO 639-1), or three letters. Common mistakes are `en_US` (an underscore, the way many locale libraries print it; the tag is `en-US`) and a language's name (`english`; the tag is `en`).

- **`html-lang-hard-coded`**: an app set up for two or more languages whose `<html lang>` is written in as one of them, with no code that changes it. German and French pages then say they are English. Regional variants of one language (`en-US`, `en-GB`) count as one.

Where they look:

- HTML documents: each package's `index.html` (Vite, Vue, Angular), `public/index.html` (Create React App, Vue CLI), `src/index.html` and SvelteKit's `src/app.html` (the shell SvelteKit serves every page in), and `.html` and `.htm` files in the source folders that are whole documents. They are read as text, never run, in every repo. Fragments, such as an Angular component's template, are skipped.
- Astro layouts: `.astro` files in the source folders whose template has the `<html>` start tag. The frontmatter (the `---` fenced script at the top) is skipped, and the template is read like an HTML document: `lang={Astro.currentLocale}` is computed and left alone. Components without an `<html>` tag are skipped.
- JSX: `<html>` in a root layout (Next.js App Router `app/layout.tsx`, a server-rendered shell) for invalid values, and `<Html>` from `next/document`. JSX `<html>` with no `lang` or `lang=""` is [`repo/jsx-a11y/html-has-lang`](index.md).
- Nuxt: `app.head.htmlAttrs.lang` in `nuxt.config` (and Nuxt 2's `head.htmlAttrs.lang`), and `htmlAttrs` in `useHead` and `useServerHead` calls in the app's `.vue` and script files (unhead in a plain Vue app too).

How `html-lang-hard-coded` knows the app is translated, per package:

- Next.js: `i18n.locales` in `next.config.*`.
- Astro: `i18n.locales` in `astro.config.*`.
- An i18n library in the package's dependencies (next-intl, next-i18next, react-intl, react-i18next, i18next, vue-i18n, @nuxtjs/i18n, ngx-translate, Transloco, Lingui, svelte-i18n, sveltekit-i18n, typesafe-i18n, Paraglide, astro-i18next, @astrolicious/i18n) and either a locale list in its code (`locales: [...]` in next-intl's `defineRouting`, Nuxt i18n or Lingui, i18next `supportedLngs`, Transloco `availableLangs`, ngx-translate `addLangs([...])`, the message keys of vue-i18n's `createI18n({ messages })`, or a constant such as `const LOCALES = [...]`), or one message file or folder per language in a `messages`, `locales`, `lang`, `i18n` or `translations` folder (`src/lang/en.json` and `src/lang/ja.json`; `public/locales/en/` and `public/locales/de/`).

It then reports each literal `lang` in the package: JSX `<html lang="en">`, `<Html lang="en">` from `next/document` (a `lang` you pass wins over the one Next.js sets from the active locale), `htmlAttrs: { lang: 'en' }`, `lang="en"` in the package's `index.html` or SvelteKit `src/app.html`, and `<html lang="en">` in an Astro layout. It stays quiet when the package sets `lang` from data anywhere (`<html lang={locale}>`, `htmlAttrs: { lang: locale }`, `<html lang={Astro.currentLocale}>`, `lang="%lang%"` in `app.html`, spread props), or sets it while the app runs or on the server: `document.documentElement.lang = …` (in scripts and in `.svelte` and `.astro` files), `setAttribute('lang', …)` on the root element, @nuxtjs/i18n's `useLocaleHead()`, react-helmet's `htmlAttributes`, or a SvelteKit hook whose `transformPageChunk` rewrites `lang`. Angular apps that use Angular's own i18n (`i18n` or `localize` in `angular.json`) are skipped too: `ng build --localize` writes each locale's `lang`.

What source can't settle is left alone:

- a `lang` written with template code (`lang="{{ locale }}"`, `lang="<%= lang %>"`, `lang="%LANG%"`) or bound (`[lang]`, `[attr.lang]`, `:lang`, `lang={locale}`): the value is set when the page is built or rendered;
- template code or spread props in the tag (`<html {{ htmlAttrs }}>`, `<Html {...props}>`) when `lang` is missing: they may add it;
- `<Html>` with no `lang` when a `next.config.*` in the repo sets `i18n`: Next.js then sets `lang` from the active locale;
- an Angular app whose `angular.json` turns on `localize`: `ng build --localize` writes each locale's `lang` into its `index.html`;
- a Nuxt app with no `lang` set when its config names a module that may set one (`@nuxtjs/i18n`, `@nuxtjs/seo`, site config), when a template uses Nuxt's `<Html>` component, or when the app has its own `app.html`.

Scan the running pages for the language of their content: [`at/page-language-mismatch`](../at/page-language-mismatch.md) compares `lang` with the text, and [`static/html-has-lang`](../static/html-has-lang.md) and [`static/html-lang-valid`](../static/html-lang-valid.md) check the rendered `<html>`.

## Who it affects

Screen readers choose their voice and pronunciation rules from `lang`. With no language, or one they can't read, they fall back to the user's default voice, so a page in another language is read with the wrong accent, often too garbled to follow. Braille translation, hyphenation, spell checkers and browser translation also go by `lang`.

## Tier

`html-lang-missing` is `likely`: a build step or a framework can add `lang` to a template after the source is written. In a Nuxt app a module or layer the scan can't see may set it, so it stays `likely` there too, and so do `html-lang-empty` and `html-lang-invalid` in `htmlAttrs`: a later `useHead` call can replace the value.

`html-lang-hard-coded` is `needs-review`. The app's config shows it serves several languages and the source shows one fixed `lang`, but code the scan can't follow may still update it (a plugin, a package, the server). Each finding asks whether `lang` changes when you switch the app to another of its languages. See [Understanding 3.1.1 Language of Page](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html): the default language of each page must be set in code, and a translated page has its own default language. `html-lang-empty` and `html-lang-invalid` are `violation` on a literal `<html>` element with nothing else that could set its attributes (no spread props, no template code in the tag), because the value is right there in the source; otherwise `likely`.

## How to fix

Each finding's `fix` names the attribute to change, with the exact value when the rule can tell what was meant (`Replace lang="en_US" on <html> with lang="en-US".`). `evidence.data.lang` holds the value written and `evidence.data.suggested` the suggestion.

```html
<!-- index.html: before -->
<html>
  <!-- after -->
  <html lang="en"></html>
</html>
```

```tsx
// pages/_document.tsx
import { Head, Html, Main, NextScript } from 'next/document';

export default function Document() {
  return (
    <Html lang="en">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
```

For a Nuxt app, set `lang` in `nuxt.config`:

```ts
export default defineNuxtConfig({
  app: { head: { htmlAttrs: { lang: 'en' } } },
});
```

For an app in several languages, set `lang` from the active locale. A `html-lang-hard-coded` finding's `fix` is written for where the fixed `lang` is: remove it from `<Html>` so Next.js sets it, use `<html lang={locale}>` in `app/[locale]/layout`, call `useLocaleHead()` in Nuxt, write `lang="%lang%"` in SvelteKit's `app.html` and fill it in from a hook, use `<html lang={Astro.currentLocale}>` in an Astro layout, or set `document.documentElement.lang` when a single-page app changes language. The message of a SvelteKit or Astro finding ends with a sentence naming the framework, so the fix can name its API. `evidence.data` has the fixed `lang`, the `locales` found and the `localeSource` they came from.

```ts
// SvelteKit: src/app.html has <html lang="%lang%">; src/hooks.server.ts fills it in
export const handle: Handle = ({ event, resolve }) =>
  resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%lang%', event.locals.locale ?? 'en'),
  });
```

```ts
// vue-i18n: keep <html lang> in step with the active locale
watch(
  i18n.global.locale,
  (locale) => {
    document.documentElement.lang = locale;
  },
  { immediate: true },
);
```

More framework examples: see [Set `lang` from the active locale](../at/page-language-mismatch.md#set-lang-from-the-active-locale).

## Examples

- Barrier: [`fixtures/repos/vue-sample/index.html`](../../../fixtures/repos/vue-sample/index.html) (a Vite entry document with no `lang`)
- Barrier: [`fixtures/repos/vue-sample/src/static/Privacy.html`](../../../fixtures/repos/vue-sample/src/static/Privacy.html) (`lang=""`), with its correct pattern [`PrivacyOk.html`](../../../fixtures/repos/vue-sample/src/static/PrivacyOk.html)
- Barrier: [`fixtures/repos/react-sample/src/LocaleShell.tsx`](../../../fixtures/repos/react-sample/src/LocaleShell.tsx) (`lang="en_US"`), with its correct pattern [`LocaleShellOk.tsx`](../../../fixtures/repos/react-sample/src/LocaleShellOk.tsx)
- Barrier: [`fixtures/repos/react-sample/src/NextDocument.tsx`](../../../fixtures/repos/react-sample/src/NextDocument.tsx) (`<Html>` with no `lang`), with its correct pattern [`NextDocumentOk.tsx`](../../../fixtures/repos/react-sample/src/NextDocumentOk.tsx)

- Barrier: the locale layout of [`fixtures/repos/i18n-sample/apps/next-intl-app/`](../../../fixtures/repos/i18n-sample/apps/next-intl-app/) (`<html lang="en">` with next-intl locales `en`, `de` and `fr` in `src/i18n/routing.ts`), with its correct pattern in [`apps/next-intl-ok/`](../../../fixtures/repos/i18n-sample/apps/next-intl-ok/) (`<html lang={locale}>`)
- Barrier: [`fixtures/repos/i18n-sample/apps/pages-shop/pages/_document.tsx`](../../../fixtures/repos/i18n-sample/apps/pages-shop/pages/_document.tsx) (`<Html lang="en">` with `i18n` in `next.config.js`), with its correct pattern [`apps/pages-shop-ok/pages/_document.tsx`](../../../fixtures/repos/i18n-sample/apps/pages-shop-ok/pages/_document.tsx)
- Barrier: [`fixtures/repos/i18n-sample/apps/vue-spa/index.html`](../../../fixtures/repos/i18n-sample/apps/vue-spa/index.html) (vue-i18n, English and Spanish), with its correct pattern [`apps/vue-spa-ok/src/i18n.ts`](../../../fixtures/repos/i18n-sample/apps/vue-spa-ok/src/i18n.ts), which keeps `lang` in step with the locale
- Barrier: [`fixtures/repos/i18n-sample/apps/react-intl-app/public/index.html`](../../../fixtures/repos/i18n-sample/apps/react-intl-app/public/index.html) (react-intl messages in `src/lang/en.json` and `src/lang/ja.json`)
- Barrier: [`fixtures/repos/i18n-sample/apps/nuxt-shop/nuxt.config.ts`](../../../fixtures/repos/i18n-sample/apps/nuxt-shop/nuxt.config.ts) (Nuxt i18n with `htmlAttrs: { lang: 'en' }`), with its correct pattern [`apps/nuxt-ok/app.vue`](../../../fixtures/repos/i18n-sample/apps/nuxt-ok/app.vue) (`useLocaleHead()`)
- Barrier: [`fixtures/repos/i18n-sample/apps/nuxt-blog/nuxt.config.ts`](../../../fixtures/repos/i18n-sample/apps/nuxt-blog/nuxt.config.ts) (`lang: 'en_GB'`) and [`layouts/default.vue`](../../../fixtures/repos/i18n-sample/apps/nuxt-blog/layouts/default.vue) (`useHead` with `lang: ''`)
- Barrier: [`fixtures/repos/i18n-sample/apps/nuxt-docs/nuxt.config.ts`](../../../fixtures/repos/i18n-sample/apps/nuxt-docs/nuxt.config.ts) (no `lang` anywhere)
- Barrier: [`fixtures/repos/i18n-sample/apps/svelte-intl/src/app.html`](../../../fixtures/repos/i18n-sample/apps/svelte-intl/src/app.html) (`lang="en"` with Paraglide messages in English, German and French), with its correct pattern [`apps/svelte-intl-ok/src/hooks.server.ts`](../../../fixtures/repos/i18n-sample/apps/svelte-intl-ok/src/hooks.server.ts) (`lang="%lang%"`, filled in by `transformPageChunk`)
- Barrier: [`fixtures/repos/i18n-sample/apps/astro-intl/src/layouts/Base.astro`](../../../fixtures/repos/i18n-sample/apps/astro-intl/src/layouts/Base.astro) (`lang="en"` with three locales in `astro.config.mjs`) and [`Plain.astro`](../../../fixtures/repos/i18n-sample/apps/astro-intl/src/layouts/Plain.astro) (no `lang`), with the correct pattern [`apps/astro-intl-ok/src/layouts/Base.astro`](../../../fixtures/repos/i18n-sample/apps/astro-intl-ok/src/layouts/Base.astro) (`lang={Astro.currentLocale}`)

How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
