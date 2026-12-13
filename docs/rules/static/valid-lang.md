---
axe: valid-lang
title: Invalid language code on part of a page
wcag: [3.1.2]
---

# Invalid language code on part of a page

**Rule:** `static/valid-lang` · **WCAG:** 3.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `valid-lang`)

## What it catches

An element inside the page, anything other than `<html>` itself, whose `lang` attribute isn't a valid language code. You put `lang` on a passage in another language (`<blockquote lang="fr">`) so that screen readers switch to the right voice for it. With a code they don't recognize, they can't.

Three axe rules deal with language, and each covers one case:

| Case                                                    | Example                  | Rule                                    |
| ------------------------------------------------------- | ------------------------ | --------------------------------------- |
| The page has no language                                | `<html>`                 | [`html-has-lang`](html-has-lang.md)     |
| The page language isn't a valid code                    | `<html lang="english">`  | [`html-lang-valid`](html-lang-valid.md) |
| A part of the page has a language code that isn't valid | `<blockquote lang="sp">` | `valid-lang` (this page)                |

The usual places are language switchers (each language's name written in that language and marked with its code), quotes, and content in several languages from a CMS. The mistakes are the same as for the page language: a language name (`lang="french"`), a made-up abbreviation (`sp` for Spanish, which is `es`), a country code instead of a language code (`jp` for Japanese, which is `ja`), or an underscore (`pt_BR` instead of `pt-BR`). An empty `lang=""` is allowed and means the language is unknown.

axe only checks `lang` values that are there. A French quote with no `lang` at all passes, because axe can't tell which language a piece of text is in. Check passages in other languages by hand. The fixture [`wcag/3-1-2-language-of-parts.html`](../../../fixtures/site/wcag/3-1-2-language-of-parts.html) shows that case.

## Who it affects

Screen reader users. A passage with an invalid code is read with the page's voice, so "Español" in a language menu is pronounced as an English word, and a whole quote in another language becomes hard or impossible to follow. Braille translation and browser translation tools also rely on the code.

## How to fix

Correct the code. It uses the same format as the page language: a two- or three-letter code for the language, optionally followed by a hyphen and a region (`es`, `pt-BR`). [`html-lang-valid`](html-lang-valid.md) has a table of common mix-ups.

```html
<!-- Before -->
<a href="/es/" lang="sp" hreflang="es">Español</a>

<!-- After -->
<a href="/es/" lang="es" hreflang="es">Español</a>
```

`lang` describes the language of the element's own text. On a link, `hreflang` describes the language of the page it leads to. axe doesn't check `hreflang`, but it uses the same codes, so keep it right too.

**React and Vue:** nothing differs; `lang` is the same attribute in JSX and in Vue templates. If the codes come from data, such as a list of locales, make sure they use hyphens, not underscores.

## Correct pattern

A customer review quoted in German, and a language switcher where each language's name is marked with its code.

```html
<p>A review from a customer in Germany:</p>
<blockquote lang="de">
  <p>Die Jacke hält auch bei starkem Regen dicht.</p>
</blockquote>
<p>
  This page in other languages:
  <a href="/fr/" lang="fr" hreflang="fr">Français</a>,
  <a href="/es/" lang="es" hreflang="es">Español</a>,
  <a href="/pt-br/" lang="pt-BR" hreflang="pt-BR">Português (Brasil)</a>
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/help --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/valid-lang` no longer fires on that element.

## Examples

- Barrier: [`fixtures/site/static/lang-part-invalid.html`](../../../fixtures/site/static/lang-part-invalid.html) (a language link marked `lang="sp"`)
- Correct pattern: [`fixtures/site/static/valid-lang-ok.html`](../../../fixtures/site/static/valid-lang-ok.html) (the code above)

## Further reading

- [axe-core rule `valid-lang` on Deque University](https://dequeuniversity.com/rules/axe/4.14/valid-lang)
- [Understanding SC 3.1.2 Language of Parts](https://www.w3.org/WAI/WCAG22/Understanding/language-of-parts.html) (W3C)
- [Choosing a language tag](https://www.w3.org/International/questions/qa-choosing-language-tags) (W3C Internationalization)
- Related pages: [`html-has-lang`](html-has-lang.md) (the page has no language) and [`html-lang-valid`](html-lang-valid.md) (the page language isn't a valid code)
