---
axe: html-has-lang
title: Page without a language
wcag: [3.1.1]
---

# Page without a language

**Rule:** `static/html-has-lang` · **WCAG:** 3.1.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `html-has-lang`)

## What it catches

A page whose `<html>` element has no `lang` attribute, or an empty one (`lang=""`). The `lang` attribute tells browsers, screen readers and other assistive technology which language the page is written in. This rule only checks that the attribute is there and not empty.

Three axe rules deal with language, and each covers one case:

| Case                                                    | Example                  | Rule                                    |
| ------------------------------------------------------- | ------------------------ | --------------------------------------- |
| The page has no language                                | `<html>`                 | `html-has-lang` (this page)             |
| The page language isn't a valid code                    | `<html lang="english">`  | [`html-lang-valid`](html-lang-valid.md) |
| A part of the page has a language code that isn't valid | `<blockquote lang="sp">` | [`valid-lang`](valid-lang.md)           |

Only the top-level page is checked, not the documents inside its frames. [`at/frame-language-missing`](../at/frame-language-missing.md) asks about same-origin frames whose document has no `lang`.

The usual causes are templates and starter kits that leave `lang` out, pages built outside the main layout (error pages, HTML emails, one-off landing pages), and single-page apps that render into a `<div id="app">` and never touch the `<html>` element in `index.html`.

## Who it affects

Screen readers choose a voice and pronunciation rules from the page language. With no language set, they use the user's default, so someone whose screen reader is set to French hears an English page pronounced as if it were French, which can be impossible to follow. Braille translation depends on the language too. Browsers use it to offer translation, to hyphenate words, to check spelling in form fields, and to pick the right font for languages that share characters, such as Chinese and Japanese.

## How to fix

Add `lang` to the `<html>` element, set to the code of the page's main language: `en` for English, `fr` for French, `de` for German. That one attribute covers the whole page.

```html
<!-- Before -->
<html>
  …
</html>

<!-- After -->
<html lang="en">
  …
</html>
```

Also:

- **Use the language of the content,** not the reader's country.
- **On a site in several languages,** each page's `lang` matches that page's language. A single-page app that switches language without reloading updates it in script: `document.documentElement.lang = 'fr'`.
- **A region is optional** (`en-GB`, `pt-BR`). [`html-lang-valid`](html-lang-valid.md) explains the format.

**React:** in a client-rendered app (for example, one built with Vite), the `<html>` element is in `index.html`, not in a component, so add `lang` there. In the Next.js App Router, the root layout renders it (in the Pages Router, it's `pages/_document.jsx`):

```jsx
// app/layout.jsx
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

**Vue:** in a Vite app, add it to `index.html`. In Nuxt, set it in the config:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  app: { head: { htmlAttrs: { lang: 'en' } } },
});
```

## Correct pattern

A page that declares its language on the `<html>` element.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>About us | Trail Shop</title>
  </head>
  <body>
    <main>
      <h1>About us</h1>
      <p>We sell outdoor clothing and shoes, and we repair what we sell.</p>
    </main>
  </body>
</html>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/about --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/html-has-lang` no longer fires on the page. If `static/html-lang-valid` fires instead, the attribute is there but its value isn't a language code.

## Examples

- Barrier: [`fixtures/site/static/missing-lang.html`](../../../fixtures/site/static/missing-lang.html) (a page with no `lang`)
- Correct pattern: [`fixtures/site/static/html-has-lang-ok.html`](../../../fixtures/site/static/html-has-lang-ok.html) (the code above)

## Further reading

- [axe-core rule `html-has-lang` on Deque University](https://dequeuniversity.com/rules/axe/4.14/html-has-lang)
- [Understanding SC 3.1.1 Language of Page](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html) (W3C)
- Related pages: [`html-lang-valid`](html-lang-valid.md) (the page language isn't a valid code) and [`valid-lang`](valid-lang.md) (a part of the page has an invalid code)
