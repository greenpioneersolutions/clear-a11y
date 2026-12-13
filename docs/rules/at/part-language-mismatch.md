---
id: at/part-language-mismatch
title: A passage is not in the language set for it
engine: engine-at
wcag: [3.1.2]
tier: likely
---

# A passage is not in the language set for it

**Rule:** `at/part-language-mismatch` · **WCAG:** 3.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A passage whose language doesn't match its effective `lang`, in either of two ways:

- **Wrong `lang`:** the passage has its own `lang`, or sits in an element with one, but that names a different language: a German quote marked `lang="it"`, or an English image name inside a figure marked `lang="nl"`.
- **Missing `lang`:** the passage is in another language and has no `lang` of its own, so it takes the page's: a Spanish notice on an English page, or a French phrase quoted in an English sentence.

The rule reads the page's text in reading order and groups it by the element its language comes from (the nearest ancestor with `lang`). Each block (a paragraph, a list item, a cell) is a passage, and an element inside it with its own `lang` (`<span lang="fr">`) is a passage of its own, left out of the block's text. An image's name (`alt`, `aria-label`, `aria-labelledby`) is a passage in the image's language. Code (`<code>`, `<pre>`, `<kbd>`, `<samp>`, `<var>`), form fields, `translate="no"`, hidden text and text inside `role="img"` are skipped.

An offline language detector ([eld](https://github.com/nitotm/efficient-language-detector-js), character n-grams, nothing sent over the network) guesses each language, reading long text in windows as described for `at/page-language-mismatch`. The rule reports:

- **An element with a `lang` other than the page's own** (including one that repeats the page's language, such as `<main lang="en">`): all the text that `lang` covers, read as one piece, from **10 letters**. The author made a claim about exactly this text, so a few words ("Bonne année !") are enough to ask about.
- **A single passage** inside the page, or inside such an element, whose text as a whole matched: from **40 letters**, because shorter strings on an otherwise matching page are mostly names, dishes, brands and product names.
- **A quoted phrase** (`"…"`, `“…”`, `«…»`, `„…“`) inside a passage of at least 40 letters that matched: from **15 letters**, with a stricter margin (the declared language must score at most 70% of the language found). A straight `"` only counts as a quotation mark next to a space, bracket, dash or punctuation, so inch marks (`27"`) don't pair up.

Each judgement uses the same conditions as `at/page-language-mismatch`: a language the detector knows, written in a script its model covers, a reliable result that isn't a close neighbour, the declared language at most 85% of the language found, and short text that isn't all capitalised words. Passages inside the page aren't judged when the page itself is reported by `at/page-language-mismatch`, and passages inside an element aren't judged when that element is reported. Up to 10 per page. See [`at/page-language-mismatch`](page-language-mismatch.md) for the list of languages.

Proper names, technical terms and words that have become part of the surrounding language don't need their own `lang` ([Understanding 3.1.2](https://www.w3.org/WAI/WCAG22/Understanding/language-of-parts.html)), which is why short passages and names are left out, and why short results are questions.

## Who it affects

Screen readers switch voice and pronunciation when `lang` changes. A passage with the wrong `lang`, or none, is read with the surrounding language's rules, which can make it impossible to understand. Braille translation and browser translation also go by `lang`.

## Tier

`likely` when the passage has 60 letters or more, the declared language scores at most 70% of the language found, and fewer than half its words are capitalised (product names, places and people). Otherwise `needs-review`, with a yes/no question; quoted phrases are always `needs-review`. Never `violation`: the detector is statistical, and only a person can tell a quote from a name.

## Evidence

`evidence.html` is the element (the element with the wrong `lang`, or the passage); `evidence.data` has the declared and detected language codes, the number of letters judged, the declared language's score as a share of the detected one (`scoreRatio`), the detector and its database, and the text (the quoted phrase, when that is what differs).

## How to fix

Put `lang` on the element that holds the passage, naming its language, and correct a `lang` that names the wrong one:

```html
<!-- before -->
<p>The guide welcomes every group with "Bienvenue au musée, suivez-moi".</p>
<span lang="it">"Wer fremde Sprachen nicht kennt, weiß nichts von seiner eigenen"</span>
<!-- after -->
<p>The guide welcomes every group with <span lang="fr">"Bienvenue au musée, suivez-moi"</span>.</p>
<span lang="de">"Wer fremde Sprachen nicht kennt, weiß nichts von seiner eigenen"</span>
```

An image's name is in the language of the image element, so a figure marked `lang="nl"` needs a Dutch `alt`, or `lang="en"` on the image.

## Examples

- Barrier: [`fixtures/site/at/part-language-mismatch.html`](../../../fixtures/site/at/part-language-mismatch.html)
- Correct pattern: [`fixtures/site/at/part-language-mismatch-ok.html`](../../../fixtures/site/at/part-language-mismatch-ok.html)
