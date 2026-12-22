---
id: at/spaced-letters
title: Letters spaced out with spaces inside a word
engine: engine-at
wcag: [1.3.2]
tier: likely
---

# Letters spaced out with spaces inside a word

**Rule:** `at/spaced-letters` · **WCAG:** 1.3.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A word spread out by typing a space between its letters, such as `S A L E` or `W e l c o m e` ([F32](https://www.w3.org/WAI/WCAG22/Techniques/failures/F32)). The rule reads the page's text and reports a run of four or more single letters on one line, each one to three spaces apart. Any space character counts: ordinary spaces, no-break spaces (`&nbsp;`), thin spaces and tabs.

It leaves alone:

- initials and abbreviations with periods (`J. R. R. Tolkien`, `U.S.A.`);
- three letters or fewer (`N E W` is too short to tell from initials);
- letters in alphabetical order, which are a list rather than a word (an A to Z index, answer options `a b c d`, grades `A B C D E`), and the same letter repeated;
- letters in a mix of cases no word is written in (`a B c D`), digits, and scripts without upper and lower case;
- text in `<code>`, `<kbd>`, `<samp>`, `<pre>`, form fields, editable regions and hidden content.

Each word is reported once per page, at most 10 words.

## Who it affects

Screen readers read each letter on its own, "S, A, L, E", so people hear a string of letters instead of a word, and may not recognise it at all. Braille displays show the letters with gaps. Search, translation and text-to-speech tools miss the word too.

## Tier

`likely`: [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) lists F32, using white space characters to control spacing within a word, as a failure. Letters with spaces between them in the text are found deterministically, but a run of single letters can still be something other than a word (a code, a list), so a person confirms.

## Evidence

`evidence.data` has `text` (the letters as written, one space apart) and `word` (the word they spell).

## How to fix

Write the word normally and spread it out with CSS `letter-spacing` ([C8](https://www.w3.org/WAI/WCAG22/Techniques/css/C8)):

```html
<!-- before -->
<p>S A L E: up to half price</p>
<!-- after -->
<p><span class="spread">Sale</span>: up to half price</p>
<style>
  .spread {
    letter-spacing: 0.5em;
    text-transform: uppercase;
  }
</style>
```

## Examples

- Barrier: [`fixtures/site/at/spaced-letters.html`](../../../fixtures/site/at/spaced-letters.html)
- Correct pattern: [`fixtures/site/at/spaced-letters-ok.html`](../../../fixtures/site/at/spaced-letters-ok.html)
