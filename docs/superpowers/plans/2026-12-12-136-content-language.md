# P9: content language doesn't match `lang` (#136)

> Per-PR plan for P9 of the #115/#120 build plan (the program plan is not committed). One PR. It adds a third-party dependency.

**Goal:** report text whose language doesn't match its effective `lang`: the page's default language (3.1.1) and the language of parts (3.1.2). Today engine-static (axe) checks only that `lang` is present and valid.

**Base:** `origin/feat/137-138-structure-from-styling` (PR #156, stacked on #153). Branch `feat/136-content-language`. No `packages/core` change, no schema change, no tier-policy change, no new `violation`.

## Investigation

12 external misses, all with selector `*` (any finding on the page with the right criterion matches):

| Row                                                | Pattern on the page                                                                                                                                | Why nothing matched                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| ACT ucwvc8 Failed 1 (3.1.1)                        | `lang="da"`, a long English paragraph                                                                                                              | Nothing compares text with `lang`.    |
| ACT ucwvc8 Failed 2 (3.1.1)                        | `lang="nl"`, one short English sentence                                                                                                            | same                                  |
| ACT ucwvc8 Failed 3 (3.1.1)                        | `lang="en"`; the only text that inherits it is a short Dutch quote (the English paragraph has its own lang)                                        | same                                  |
| ACT ucwvc8 Failed 4, 5 (3.1.1)                     | `lang="nl"`; the image's name ("Fireworks over Paris", from `alt` or a hidden `aria-labelledby`) is English                                        | same; three words, see "Limits" below |
| ACT off6ek Failed 1 to 4 (3.1.2)                   | an element whose `lang` names the wrong language (Dutch marked `fr`, English marked `fr`, French marked `nl`, an English image name in a `fr` div) | same                                  |
| GDS "html element has lang set to wrong language"  | `lang="fr"`, all text English                                                                                                                      | same                                  |
| GDS "lang not used to identify change of language" | a quoted French phrase inside an English sentence, no `lang`                                                                                       | same                                  |
| GDS "change of language with wrong language"       | the quoted French phrase marked `lang="es"`                                                                                                        | same                                  |

Noise exposure: the 17 ACT passing pages scoped to 3.1.x (including off6ek's "Paul put dire comment on tape", which is both English and French), the 4 W3C BAD "after" pages, and every seeded correct-pattern page.

## Library

Candidates checked (npm metadata, tarballs, and a test on the ACT strings): `franc`/`franc-min` (MIT, trigrams from the UDHR, 127 KB, ESM, last release 2024), `eld` (Apache-2.0, n-grams, ESM, no dependencies, released 2026-11), `tinyld` (MIT, 12 MB, CJS), `cld3-asm` (MIT wrapper of a neural model, WASM, 6.6 MB), `languagedetect` (old, 2022, no ESM), `lande` (neural, not n-gram). `franc-min` called "Fireworks over Paris" Portuguese and "Dutch idioms" German; `eld` got every ACT string right and reports reliability and per-language scores. Choice: **`eld` 2.1.1, the `small` database** (1.6 MB of data, ~53 MB heap, loaded lazily the first time the check runs). Its n-gram data ships inside the Apache-2.0 package with no separate license; the training corpus isn't documented, which the PR calls out for the maintainer.

The detector sits behind `LanguageDetector` in `src/lib/language-detector.ts`, so it can be swapped.

## Detection

- `src/lib/language-detector.ts`: `interface LanguageDetector { name; languages; detect(text): LanguageGuess }`, `loadLanguageDetector()` (lazy `import('eld/small')`, cached).
- `src/lib/language-checks.ts`: `runLanguageChecks(ctx)`. One page read collects text segments in reading order: each run of visible text keyed by the deeper of its block container and its nearest `[lang]` element, so a `<span lang="fr">` inside an English paragraph is its own segment and is left out of the paragraph's text. Image names (`alt`, `aria-label`, `aria-labelledby` text) are segments in the image's own language. Code, `pre`, `kbd`, `samp`, `var`, form fields, `translate="no"`, hidden and `aria-hidden` subtrees are skipped. Text in `<head>` is skipped.
- `src/rules/page-language-mismatch.ts` (3.1.1) and `src/rules/part-language-mismatch.ts` (3.1.2), each with a pure decision:
  - `primaryLanguage(tag)`, `judgeLanguage(text, declared, guess, { minLetters })` returns `{ detected, letters, ratio, tier } | null`.
  - Page: all text that inherits `<html lang>`, joined. Reported on `html` when it doesn't match.
  - Parts: each segment with its own `lang` (min 10 letters); each segment that inherits the page language when the page itself matched (min 40 letters); quoted phrases inside those (min 15 letters, stricter margin).
- Skip when: the declared language has no primary subtag we support, the detector isn't reliable, the detected language is the declared one or a close neighbour (`da`/`no`/`sv`, `cs`/`sk`, `hr`/`sr`/`bs`, `ms`/`id`), the declared language scores within 85% of the top score, or a short text is all capitalised words (names, titles).
- Tier: `likely` when the text has 60 letters or more and the declared language scores at most 70% of the detected one; otherwise `needs-review`. Never `violation`.

## Tests

- Unit: `language-detector.test.ts` (real `eld` on known sentences), `page-language-mismatch.test.ts`, `part-language-mismatch.test.ts` (pure decisions with stub guesses).
- Fixtures: `at/page-language-mismatch.html` (+ `-ok`), `at/part-language-mismatch.html` (+ `-ok`, a mixed-language page with `lang` on each part and proper nouns in the text), `fixtures/expected/at/*.json`.
- Integration: `engine.integration.test.ts` cases for both pairs.

## Limits

- ACT ucwvc8 Failed 4 and 5 stay missed: "Fireworks over Paris" scores Dutch at 86% of English, inside the margin that keeps short English headings from being called German. Loosening it brings back seeded noise.
- Minimum lengths and supported languages are recorded in `docs/DECISIONS.md`.
