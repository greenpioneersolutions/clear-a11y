---
id: at/page-language-mismatch
title: Page text is not in the language set on the page
engine: engine-at
wcag: [3.1.1]
tier: likely
---

# Page text is not in the language set on the page

**Rule:** `at/page-language-mismatch` · **WCAG:** 3.1.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A page whose `<html lang>` names one language while its text is written in another: an English page marked `lang="de"`, or a template copied from a French site that still says `lang="fr"`. engine-static already checks that `lang` is present and valid; this rule checks that it is right.

The page's language is `<html lang>`, or `<body lang>` when `<html>` has none. The rule reads all the text that takes its language from it, in reading order: visible text with no closer `lang`, and the names of images (`alt`, `aria-label`, `aria-labelledby`) that inherit it, up to about 6,000 characters. Text inside an element with its own `lang` is left out, because it doesn't use the page's language (`at/part-language-mismatch` checks it), even when that `lang` repeats the page's. Code (`<code>`, `<pre>`, `<kbd>`, `<samp>`, `<var>`), form fields, `translate="no"`, hidden text and text inside `role="img"` are skipped too.

An offline language detector ([eld](https://github.com/nitotm/efficient-language-detector-js), character n-grams, nothing sent over the network) guesses the language of that text. eld reads only about 350 bytes at a time, so longer text is read in windows of up to 320 bytes and the scores are combined, weighted by letters; a short banner at the top of the page doesn't decide the result. The rule reports the page when all of these hold:

- the text has at least 10 letters, after web addresses, e-mail addresses and digits are removed;
- `lang`'s primary subtag (`en` in `en-GB`; `nb` and `nn` count as `no`, `fil` as `tl`) is one of the 60 languages the detector knows (listed below); other languages are never judged;
- for languages the detector knows in one script only (Serbian in Cyrillic, Kurdish in Arabic script, Azerbaijani and Malay in Latin, Punjabi in Gurmukhi), most of the text is in that script;
- the detector calls its result reliable (for long text: windows holding at least 60% of the letters agree), and the language it finds isn't `lang`'s language or a close neighbour that short text can't tell apart (Danish, Norwegian and Swedish; Czech and Slovak; Croatian, Serbian and Bosnian);
- `lang`'s language scores at most 85% of the language found;
- short text (under 60 letters) isn't all capitalised words, which are usually names or titles.

Languages the detector knows: Amharic, Arabic, Azerbaijani, Belarusian, Bulgarian, Bengali, Catalan, Czech, Danish, German, Greek, English, Spanish, Estonian, Basque, Persian, Finnish, French, Gujarati, Hebrew, Hindi, Croatian, Hungarian, Armenian, Icelandic, Italian, Japanese, Georgian, Kannada, Korean, Kurdish, Lao, Lithuanian, Latvian, Malayalam, Marathi, Malay, Dutch, Norwegian, Oriya, Punjabi, Polish, Portuguese, Romanian, Russian, Slovak, Slovenian, Albanian, Serbian, Swedish, Tamil, Telugu, Thai, Tagalog, Turkish, Ukrainian, Urdu, Vietnamese, Yoruba and Chinese.

## Who it affects

Screen readers choose their voice and pronunciation rules from `lang`. With the wrong language, every word is read with the wrong accent and stress, often too garbled to follow. Braille translation tables, hyphenation, spell checkers and browser translation also go by `lang`, so they go wrong too.

## Tier

`likely` when the text has 60 letters or more, `lang`'s language scores at most 70% of the language found, and fewer than half its words are capitalised: a long passage gives the detector plenty to go on. Otherwise `needs-review`, with a yes/no question, because a few words can be names, quotes or loanwords ([Understanding 3.1.1](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)). Never `violation`: the detector is statistical.

## Evidence

`evidence.data` has the declared and detected language codes, the number of letters judged, the declared language's score as a share of the detected one (`scoreRatio`), the detector and its database, and the start of the text.

## How to fix

Set `lang` on `<html>` to the language most of the page is written in, and mark passages in other languages with their own `lang`:

```html
<!-- before -->
<html lang="de">
  <body>
    <p>Our bakery is open every day except Monday.</p>
  </body>
</html>
<!-- after -->
<html lang="en">
  <body>
    <p>Our bakery is open every day except Monday.</p>
  </body>
</html>
```

## Examples

- Barrier: [`fixtures/site/at/page-language-mismatch.html`](../../../fixtures/site/at/page-language-mismatch.html)
- Correct pattern: [`fixtures/site/at/page-language-mismatch-ok.html`](../../../fixtures/site/at/page-language-mismatch-ok.html)
