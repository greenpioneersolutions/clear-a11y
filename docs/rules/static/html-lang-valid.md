---
axe: html-lang-valid
title: Page language is not a valid language code
wcag: [3.1.1]
---

# Page language is not a valid language code

**Rule:** `static/html-lang-valid` · **WCAG:** 3.1.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `html-lang-valid`)

## What it catches

A page whose `<html>` element has a `lang` attribute, but set to something that isn't a language code, so browsers and screen readers can't use it. axe checks the first part of the value, the language, against the list of registered language codes.

Three axe rules deal with language, and each covers one case:

| Case                                                    | Example                  | Rule                                |
| ------------------------------------------------------- | ------------------------ | ----------------------------------- |
| The page has no language                                | `<html>`                 | [`html-has-lang`](html-has-lang.md) |
| The page language isn't a valid code                    | `<html lang="english">`  | `html-lang-valid` (this page)       |
| A part of the page has a language code that isn't valid | `<blockquote lang="sp">` | [`valid-lang`](valid-lang.md)       |

The usual mistakes are a language name instead of a code (`english`), a country code instead of a language code (`jp` for Japanese, which is `ja`), an underscore instead of a hyphen (`en_US`, a format many programming languages and servers use), and a template placeholder that was never filled in.

axe only checks the language part, so `en-XX` passes even though `XX` is not a region. It also can't tell whether the code matches the text: `lang="fr"` on an English page passes. And a country code that happens to be a real code for another language passes too: `se` is Northern Sami, not Swedish (`sv`).

## Who it affects

The same people as a missing language: a code that screen readers don't recognize is treated as no language at all, so they read the page with the user's default voice and pronunciation rules. Someone whose screen reader is set to French hears an English page pronounced as French. Browser translation, hyphenation, spell checking and font choice also depend on a code they understand.

## How to fix

Set `lang` to a valid language code: a two- or three-letter code for the language, optionally followed by a hyphen and a region or a script. For example `en`, `en-GB`, `pt-BR`, `es-419` (Spanish as used in Latin America) or `zh-Hans` (Chinese in simplified characters). When in doubt, the language part alone is enough.

```html
<!-- Before -->
<html lang="english">
  …
</html>

<!-- After -->
<html lang="en">
  …
</html>
```

Common mix-ups:

| Wrong              | Right                          | Language  |
| ------------------ | ------------------------------ | --------- |
| `english`, `en_US` | `en`, `en-US`                  | English   |
| `jp`               | `ja`                           | Japanese  |
| `cn`               | `zh` (or `zh-Hans`, `zh-Hant`) | Chinese   |
| `gr`               | `el`                           | Greek     |
| `dk`               | `da`                           | Danish    |
| `ua`               | `uk`                           | Ukrainian |
| `sp`               | `es`                           | Spanish   |

**React and Vue:** the `<html>` element is in the same place as for [`html-has-lang`](html-has-lang.md) (`index.html`, the Next.js root layout or the Nuxt config). If the value comes from a locale setting in your code or your server, check its format: a locale such as `en_US` needs its underscore turned into a hyphen (`en-US`) before it goes into `lang`.

## Correct pattern

A page for British readers, with a language and a region.

```html
<!doctype html>
<html lang="en-GB">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Delivery | Trail Shop</title>
  </head>
  <body>
    <main>
      <h1>Delivery</h1>
      <p>
        We deliver to your door in two to four working days, and collect returns free of charge.
      </p>
    </main>
  </body>
</html>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/delivery --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/html-lang-valid` no longer fires on the page.

## Examples

- Barrier: [`fixtures/site/static/lang-invalid.html`](../../../fixtures/site/static/lang-invalid.html) (`<html lang="english">`)
- Correct pattern: [`fixtures/site/static/html-lang-valid-ok.html`](../../../fixtures/site/static/html-lang-valid-ok.html) (the code above)

## Further reading

- [axe-core rule `html-lang-valid` on Deque University](https://dequeuniversity.com/rules/axe/4.14/html-lang-valid)
- [Understanding SC 3.1.1 Language of Page](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html) (W3C)
- [Choosing a language tag](https://www.w3.org/International/questions/qa-choosing-language-tags) (W3C Internationalization)
- Related pages: [`html-has-lang`](html-has-lang.md) (the page has no language) and [`valid-lang`](valid-lang.md) (a part of the page has an invalid code)
