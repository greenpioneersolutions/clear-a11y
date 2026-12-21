---
title: Page language in source (3.1.1)
engine: repo-eslint
wcag: [3.1.1]
---

# Page language in source (3.1.1)

**Rules:** `repo/page-language/html-lang-missing` (`likely`), `repo/page-language/html-lang-empty` (`likely`, `violation` on a literal `<html>`), `repo/page-language/html-lang-invalid` (`likely`, `violation` on a literal `<html>`) · **WCAG:** 3.1.1 · **Engine:** `repo-eslint` (repo scans of every kind)

## What it catches

The page's language is set once, in the template or layout that renders `<html>`. A mistake there applies to every page of the app. These rules read the places that template lives in source, with exact file and line:

- **`html-lang-missing`**: an HTML document whose `<html>` has no `lang`, or that has a doctype and no `<html>` tag at all; and Next.js's `<Html>` (imported from `next/document`, in `pages/_document.tsx`) with no `lang`.
- **`html-lang-empty`**: `lang=""` on an HTML document's `<html>` or on `<Html>`. An empty `lang` says the language is unknown.
- **`html-lang-invalid`**: a literal `lang` that isn't a valid language tag (BCP 47), on an HTML document's `<html>`, on `<Html>`, or on JSX `<html>`. The tag must be well formed (`Intl.getCanonicalLocales`) and its first part must name a language: two letters the runtime knows (ISO 639-1), or three letters. Common mistakes are `en_US` (an underscore, the way many locale libraries print it; the tag is `en-US`) and a language's name (`english`; the tag is `en`).

Where they look:

- HTML documents: each package's `index.html` (Vite, Vue, Angular), `public/index.html` (Create React App, Vue CLI) and `src/index.html`, and `.html` and `.htm` files in the source folders that are whole documents. They are read as text, never run, in every repo. Fragments, such as an Angular component's template, are skipped.
- JSX: `<html>` in a root layout (Next.js App Router `app/layout.tsx`, a server-rendered shell) for invalid values, and `<Html>` from `next/document`. JSX `<html>` with no `lang` or `lang=""` is [`repo/jsx-a11y/html-has-lang`](index.md).

What source can't settle is left alone:

- a `lang` written with template code (`lang="{{ locale }}"`, `lang="<%= lang %>"`, `lang="%LANG%"`) or bound (`[lang]`, `[attr.lang]`, `:lang`, `lang={locale}`): the value is set when the page is built or rendered;
- template code or spread props in the tag (`<html {{ htmlAttrs }}>`, `<Html {...props}>`) when `lang` is missing: they may add it;
- `<Html>` with no `lang` when a `next.config.*` in the repo sets `i18n`: Next.js then sets `lang` from the active locale;
- an Angular app whose `angular.json` turns on `localize`: `ng build --localize` writes each locale's `lang` into its `index.html`.

A layout that hard-codes `lang="en"` while the app ships several locales isn't checked yet. Scan the running pages for the language of their content: [`at/page-language-mismatch`](../at/page-language-mismatch.md) compares `lang` with the text, and [`static/html-has-lang`](../static/html-has-lang.md) and [`static/html-lang-valid`](../static/html-lang-valid.md) check the rendered `<html>`.

## Who it affects

Screen readers choose their voice and pronunciation rules from `lang`. With no language, or one they can't read, they fall back to the user's default voice, so a page in another language is read with the wrong accent, often too garbled to follow. Braille translation, hyphenation, spell checkers and browser translation also go by `lang`.

## Tier

`html-lang-missing` is `likely`: a build step or a framework can add `lang` to a template after the source is written. `html-lang-empty` and `html-lang-invalid` are `violation` on a literal `<html>` element with nothing else that could set its attributes (no spread props, no template code in the tag), because the value is right there in the source; otherwise `likely`.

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

For an app in several languages, set `lang` from the active locale instead: see [Set `lang` from the active locale](../at/page-language-mismatch.md#set-lang-from-the-active-locale).

## Examples

- Barrier: [`fixtures/repos/vue-sample/index.html`](../../../fixtures/repos/vue-sample/index.html) (a Vite entry document with no `lang`)
- Barrier: [`fixtures/repos/vue-sample/src/static/Privacy.html`](../../../fixtures/repos/vue-sample/src/static/Privacy.html) (`lang=""`), with its correct pattern [`PrivacyOk.html`](../../../fixtures/repos/vue-sample/src/static/PrivacyOk.html)
- Barrier: [`fixtures/repos/react-sample/src/LocaleShell.tsx`](../../../fixtures/repos/react-sample/src/LocaleShell.tsx) (`lang="en_US"`), with its correct pattern [`LocaleShellOk.tsx`](../../../fixtures/repos/react-sample/src/LocaleShellOk.tsx)
- Barrier: [`fixtures/repos/react-sample/src/NextDocument.tsx`](../../../fixtures/repos/react-sample/src/NextDocument.tsx) (`<Html>` with no `lang`), with its correct pattern [`NextDocumentOk.tsx`](../../../fixtures/repos/react-sample/src/NextDocumentOk.tsx)

How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
