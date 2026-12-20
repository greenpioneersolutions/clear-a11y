---
axe: html-xml-lang-mismatch
title: Page lang and xml:lang name different languages
wcag: [3.1.1]
---

# Page lang and xml:lang name different languages

**Rule:** `static/html-xml-lang-mismatch` · **WCAG:** 3.1.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `html-xml-lang-mismatch`)

## What it catches

A page whose `<html>` element has both a `lang` and an `xml:lang` attribute, and the two name different languages: `<html lang="en" xml:lang="fr">`. axe compares only the language part of each value, so `lang="en-GB" xml:lang="en-US"` passes, but `lang="en" xml:lang="fr"` doesn't.

`xml:lang` is the XML way of saying the same thing as `lang`. It comes from XHTML, and it still turns up in pages built from old XHTML templates, in content management systems that write both attributes, and in templates copied from a site in another language where only one of the two was changed. In a page served as HTML, browsers ignore `xml:lang` and the HTML standard allows it only with the same value as `lang`. In a page served as XML (XHTML), `xml:lang` is the one that counts. Either way, two values that disagree mean some tools get the wrong language.

This rule only compares the two attributes. It can't tell which one is right, or whether either matches the text. [`at/page-language-mismatch`](../at/page-language-mismatch.md) compares `lang` with the text of the page.

Four axe rules deal with language, and each covers one case:

| Case                                                    | Example                          | Rule                                    |
| ------------------------------------------------------- | -------------------------------- | --------------------------------------- |
| The page has no language                                | `<html>`                         | [`html-has-lang`](html-has-lang.md)     |
| The page language isn't a valid code                    | `<html lang="english">`          | [`html-lang-valid`](html-lang-valid.md) |
| `lang` and `xml:lang` name different languages          | `<html lang="en" xml:lang="fr">` | `html-xml-lang-mismatch` (this page)    |
| A part of the page has a language code that isn't valid | `<blockquote lang="sp">`         | [`valid-lang`](valid-lang.md)           |

## Who it affects

Screen reader users, and anyone who relies on tools that go by the page language. In a page served as HTML, browsers use `lang` and pass it on to screen readers. In a page served as XHTML, `xml:lang` wins, so a screen reader reads an English page with French pronunciation. Tools that read the markup directly, such as converters, translation and search tools, may pick either attribute. Braille translation, hyphenation and spell checking follow whichever language the browser settled on. Because the result depends on how the page is served and which tool reads it, the page can work in one setup and not in another, which makes the problem hard to spot by hand.

## How to fix

Decide which language the page is in, then either delete `xml:lang` or give it the same value as `lang`.

- A page served as HTML (`text/html`, which is almost every page on the web): delete `xml:lang`. It does nothing there.
- A page served as XHTML (`application/xhtml+xml`), or a template shared with XML output: keep both, with the same value.

```html
<!-- Before -->
<html lang="en" xml:lang="fr">
  …
</html>

<!-- After: HTML -->
<html lang="en">
  …
</html>

<!-- After: XHTML, or both attributes needed -->
<html lang="en" xml:lang="en">
  …
</html>
```

If both values come from code, set them from one variable, so they can't drift apart again.

## Correct pattern

A page for British readers, with `lang` and `xml:lang` set to the same value.

```html
<!doctype html>
<html lang="en-GB" xml:lang="en-GB">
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

A finding counts as fixed when `static/html-xml-lang-mismatch` no longer fires on the page.

## Examples

- Barrier: [`fixtures/site/static/xml-lang-mismatch.html`](../../../fixtures/site/static/xml-lang-mismatch.html) (`<html lang="en" xml:lang="fr">`)
- Correct pattern: [`fixtures/site/static/html-xml-lang-mismatch-ok.html`](../../../fixtures/site/static/html-xml-lang-mismatch-ok.html) (the code above)

## Further reading

- [axe-core rule `html-xml-lang-mismatch` on Deque University](https://dequeuniversity.com/rules/axe/4.14/html-xml-lang-mismatch)
- [Understanding SC 3.1.1 Language of Page](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html) (W3C)
- [Declaring language in HTML](https://www.w3.org/International/questions/qa-html-language-declarations) (W3C Internationalization)
- Related pages: [`html-has-lang`](html-has-lang.md) (the page has no language), [`html-lang-valid`](html-lang-valid.md) (the page language isn't a valid code) and [`at/page-language-mismatch`](../at/page-language-mismatch.md) (the page language doesn't match its text)
