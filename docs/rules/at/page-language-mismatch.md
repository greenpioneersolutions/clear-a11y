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

Four signals are checked, from the most certain to the least. The first one that finds a problem reports it.

### 1. The script

Every language is usually written in one script: English in Latin letters, Russian in Cyrillic, Arabic in Arabic script, Chinese in Han characters, Amharic in Ethiopic, Thai in Thai. The script a `lang` is written in comes from the language tag itself (`new Intl.Locale(lang).maximize().script`, the Unicode CLDR "likely subtags" data built into Node), and the script of the text comes from its characters. Neither is a guess, so this works on short text and on languages the detector below doesn't know. The rule reports the page when:

- the text has at least 5 letters;
- at most 20% of them are in the script `lang`'s language is written in, and at least 60% are in one other script. Han characters count three times and kana, Hangul, Ethiopic and other syllables twice, because one of them carries about as much as two or three Latin letters, so a Chinese page with an English menu isn't read as mostly Latin;
- short text (under 60 letters) in a script with capital letters (Latin, Cyrillic, Greek, Armenian) isn't all capitalised words, which are usually names.

Japanese counts Han, hiragana and katakana as its own, Korean counts Hangul and Han, and Chinese counts Han in both simplified and traditional forms. Languages written in more than one script in everyday use (Serbian, Bosnian, Kurdish, Azerbaijani, Punjabi, Uzbek, Kazakh, Turkmen, Mongolian, Malay, Sindhi, Kashmiri, Uyghur, Hausa, Fula, Vai and the Berber languages) are skipped unless the tag names the script (`sr-Latn`, `pa-Arab`). So are `und`, `mul`, `zxx` and private-use tags.

### 2. The language detector

An offline language detector ([eld](https://github.com/nitotm/efficient-language-detector-js), character n-grams, nothing sent over the network) guesses the language of that text. eld reads only about 350 bytes at a time, so longer text is read in windows of up to 320 bytes and the scores are combined, weighted by letters; a short banner at the top of the page doesn't decide the result. The rule reports the page when all of these hold:

- the text has at least 10 letters, after web addresses, e-mail addresses and digits are removed;
- `lang`'s primary subtag (`en` in `en-GB`; `nb` and `nn` count as `no`, `fil` as `tl`) is one of the 60 languages the detector knows (listed below); other languages are never judged;
- for languages the detector knows in one script only (Serbian in Cyrillic, Kurdish in Arabic script, Azerbaijani and Malay in Latin, Punjabi in Gurmukhi), most of the text is in that script;
- the detector calls its result reliable (for long text: windows holding at least 60% of the letters agree), and the language it finds isn't `lang`'s language or a close neighbour that short text can't tell apart (Danish, Norwegian and Swedish; Czech and Slovak; Croatian, Serbian and Bosnian);
- `lang`'s language scores at most 85% of the language found;
- short text (under 60 letters) isn't all capitalised words, which are usually names or titles.

A few words are often too close to call. On a Dutch page (`lang="nl"`) whose only text in the page's language is the image name "Fireworks over Paris" (W3C ACT rule ucwvc8, Failed Examples 4 and 5), the detector reads English, but Dutch scores 86% of English on those 18 letters, just above the 85% margin, and the fallback detector below waits for 80 letters. Lowering either bar to reach them would turn names and short labels on correct pages into questions, so these pages aren't reported. A frame's document with no language at all is [`at/frame-language-missing`](frame-language-missing.md).

Languages the detector knows: Amharic, Arabic, Azerbaijani, Belarusian, Bulgarian, Bengali, Catalan, Czech, Danish, German, Greek, English, Spanish, Estonian, Basque, Persian, Finnish, French, Gujarati, Hebrew, Hindi, Croatian, Hungarian, Armenian, Icelandic, Italian, Japanese, Georgian, Kannada, Korean, Kurdish, Lao, Lithuanian, Latvian, Malayalam, Marathi, Malay, Dutch, Norwegian, Oriya, Punjabi, Polish, Portuguese, Romanian, Russian, Slovak, Slovenian, Albanian, Serbian, Swedish, Tamil, Telugu, Thai, Tagalog, Turkish, Ukrainian, Urdu, Vietnamese, Yoruba and Chinese.

### 3. The fallback detector

When eld can't judge the text, because `lang` names a language it doesn't know or because it isn't sure which language the text is in, a second offline detector is asked: [franc-min](https://github.com/wooorm/franc/tree/main/packages/franc-min) (trigram profiles for the 82 languages with 8 million speakers or more, nothing sent over the network). It knows languages eld doesn't, such as Swahili, Indonesian, Hausa, Somali, Zulu, Kazakh, Uzbek and Nepali, so `lang="en"` on a Swahili page, or `lang="id"` on an English page, gets a question. franc reads the first 2,048 characters of the text. The rule asks about the page when all of these hold:

- the text has at least 80 letters, after web addresses, e-mail addresses and digits are removed (franc is weaker than eld on short text);
- fewer than half its words are capitalised;
- the language franc finds isn't `lang`'s language or a close neighbour (the groups above, plus Indonesian and Malay);
- franc scores `lang`'s language, so it knows it, at most 0.85, where the language found scores 1;
- the language found leads the next language that isn't its neighbour by at least 0.08. Text in a language franc doesn't know, such as Welsh, scores nearly the same for several languages and is left alone.

These findings are always `needs-review`. franc's codes are compared in their two-letter form (`swh` is `sw`, `zlm` is `ms`).

### 4. The page's other language claims

Pages often say what language they are in somewhere besides `lang`. When the text couldn't settle it (too little text, all capitalised words, a language the detector doesn't know, or a detector result too close to call), the rule reads these claims:

- `<meta http-equiv="content-language" content="fr">`, when it names one language (a list such as `"en, fr"` describes the audience, and browsers ignore it);
- the `Content-Language` HTTP response header of the page's document, when it names one language (a list such as `de, en` describes the audience too). It is read only in the page's default state, as the server sent it: after a click or a language switch, script may have changed the text and `lang`;
- the `hreflang` of a `<link rel="alternate">` that points at the page itself (ignoring the `#fragment` and a trailing slash);
- `<meta property="og:locale" content="fr_FR">`;
- a language in one of the first two path segments of the address: `/fr/`, `/fr-ca/`, `/shop/de-de/`. Two-letter words and abbreviations that are often not languages (`/it/`, `/my/`, `/id/`, `/hr/`, `/no/` and others) don't count.

It asks about the page when the claims name another language and either:

- the detector leaned towards that same language but too narrowly to report on the text alone (any one claim is enough), or
- the claims are strong enough on their own: a `content-language` meta element, a `Content-Language` header or an `hreflang` claim, or two sources naming the same language, with more sources naming it than agree with `lang`.

When the text matches `lang`, the claims are ignored: stale metadata isn't a 3.1.1 problem, and the text is what the screen reader reads.

The header is a weaker signal than `lang`. Browsers use it only when the page sets no language of its own, and `lang` on `<html>` wins over it (W3C, [HTTP headers, meta elements and language information](https://www.w3.org/International/questions/qa-http-and-lang)). So it never overrides a text check and never raises the tier. It only moves the confidence of a finding a step (0.05): up when the header names the language the finding found, down when it agrees with `lang`.

### Language switchers in single-page apps

Many apps have a language switcher that rewrites the text in place, without loading a new page, and leaves `<html lang>` alone. In the page's default state, engine-at looks for one such control: a visible button, or a link to a `#fragment` or `javascript:`, whose name is a language's own name ("Français", "Deutsch", "日本語") or its name in the page's language ("French" on an English page). The name may have the language code beside it ("FR Français"), and a bare code ("FR") counts when the control's `hreflang` or `lang` names that language. It has to be a language other than the page's, and not a close neighbour the detector can't tell apart.

engine-at reloads the page, presses that one control, waits for the page to settle and checks the page's language again with the script check and the detector. It reports the switcher when the text now reads as the language the switcher named (or is written in that language's script) and `lang` still names the old language. The finding points at the switcher, because its handler is where `lang` has to be updated. Nothing is reported when the app updates `lang`, when the text doesn't change to that language (the control did something else), or when the page's language was already reported before the press.

Only one switcher is pressed per page, and only when button probes are on (`at.probeButtons` above 0). Links to other addresses aren't pressed: those are pages of their own, scanned when they are in the target list.

#### Switchers in menus and language pickers

Many sites hide the language choices in a menu ("Language", a globe icon) or offer them as a `<select>`. The state explorer (engine-states) reaches those:

- **In a menu:** after it opens a menu, popover, disclosure or dialog, it reads the buttons, menu items and same-document links inside it, and asks engine-at (through the runner) whether each one names another language, with the same name rules as above.
- **In a `<select>`:** it reads the options of each visible single select on the page as it loaded, and asks the same about each option's label (and its `lang`).

It then tries up to three of them, from a fresh load (open the menu, then choose; or choose the option), and keeps the first that changes the page's text in place without loading another address. That becomes one extra state per page, `language#<code>` (for example `language#fr`), which every engine scans like any other state. In that state, engine-at judges the page's language against the language chosen, the same way as after pressing a switcher, and reports on the menu item or the select. Its finding replaces the page-level one the language checks would make in that state, so the problem is reported once.

The state is only tried when engine-at runs (the switched page is only judged there) and engine-states runs, and it counts towards `states.maxStates` and the explorer's time budget. A switcher that loads another address (`/fr/`, `?lang=fr`), or that changes the URL path with the history API, isn't followed: that address is a page of its own.

## Pages it can't check

When the rule can't compare the page's language with its text, and no signal found a problem, the page is listed as not checked instead of passing in silence (ADR 0026): the scan result gets an `incompletePages` entry for `at/page-language-mismatch` on that page view. That happens when:

- `lang` names a language eld doesn't know (Welsh, Irish, Galician and others), and the fallback detector doesn't confirm it either: it doesn't know the language, the text has fewer than 80 letters, or its reading isn't clear. The reason is `incomplete`. The script check still runs, so `lang="cy"` on Cyrillic text is reported, but Latin text on a Welsh page can't be confirmed as Welsh. A Swahili page marked `lang="sw"` is checked: the fallback detector reads it as Swahili.
- the text that takes the page's language has fewer than 10 letters (after addresses and digits are removed), so the detector can't judge it. The reason is `too-little-text`. A short page in another script is still reported by the script check, and a short page whose other claims disagree is still asked about.

A page with no usable `lang` isn't listed (engine-static reports a missing or invalid `lang`), and neither is a page where no text takes the page's language. Either way, diffs and retests don't count an earlier finding of this rule on that page as fixed. The two reasons differ in one way: an `incomplete` entry is a gap, so it makes the run `partial` and the page view loses its page hash, like every gap from a default engine. A `too-little-text` entry is not a gap: short pages such as a sign-in page are common, so the run stays `full` and the benchmark lists these pages on their own line (ADR 0026 Amendment 1).

## Who it affects

Screen readers choose their voice and pronunciation rules from `lang`. With the wrong language, every word is read with the wrong accent and stress, often too garbled to follow. Braille translation tables, hyphenation, spell checkers and browser translation also go by `lang`, so they go wrong too.

## Tier

The script check: `likely` from 10 letters, `needs-review` from 5. In a script with capital letters it is `likely` only when fewer than half the words are capitalised, and Latin text on a page in another script needs 60 letters, because brand and product names are written in Latin everywhere.

The fallback detector: always `needs-review`. It is only asked when eld couldn't judge the text, and its precision is its own ([Understanding 3.1.1](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)).

The page's other claims: always `needs-review`, because metadata is often copied from a template and never updated.

A language switcher (a button, a menu item or a select option): the tier of the check that found the problem after the switch (the script check or the detector), so `likely` for a long passage that clearly reads as the switcher's language.

The detector: `likely` when the text has 60 letters or more, `lang`'s language scores at most 70% of the language found, and fewer than half its words are capitalised: a long passage gives the detector plenty to go on. Otherwise `needs-review`, with a yes/no question, because a few words can be names, quotes or loanwords ([Understanding 3.1.1](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)). Never `violation`: the detectors are statistical, and the script check stays below `violation` (the maintainer's decision on #209): which language a page is in is a judgment 3.1.1 leaves to people when the signals disagree.

## Evidence

`evidence.data.basis` says which signal found the problem: `script`, `detector`, `fallback`, `claims`, or `claims+detector` (a borderline detector result that the claims agree with). Every finding has the declared language code (`declared`), the number of letters judged (`letters`) and the start of the text (`text`).

- `script`: the scripts `lang` is written in (`expectedScripts`), the script found (`foundScript`) and its share of the letters (`foundShare`), and the detector's language (`detected`) when it names one written in that script.
- `detector`: the detected language (`detected`), the declared language's score as a share of the detected one (`scoreRatio`), and the detector and its database (`detector`).
- `fallback`: the language franc found (`detected`), the declared language's score (`declaredScore`, the language found scores 1), how far the language found leads the next one (`margin`, and that language as `runnerUp`), the fallback detector (`detector`: `franc-min`), and why eld couldn't judge the text (`primaryDetector`, and `primaryResult`: `unsupported-language` or `unsure`). Filter on this basis to count the fallback's precision on its own.
- `claims` and `claims+detector`: the language the claims name (`claimed`), and for `claims+detector` the detector's reading and score share.

`claims` lists the page's other language claims (`source` and `value`; the response header is `http-header`) that agree with the language found, on every basis. `contentLanguageHeader` holds the `Content-Language` header when it named one language, whether or not it agreed.

A finding from a language switcher points at the switcher and has `trigger: "language-switcher"`, how it was switched (`control`: `button` for a switcher on the page, `menu` for an item in a menu, `select` for an option of a `<select>`), the switcher's selector and name (`switcher`, `switcherName`; for a select, the name is the option's label), the language it switches to (`target`), and the script or detector data above for the page after the switch. Findings from menus and selects are in the `language#<code>` state. Its `fix` says to set `lang` in the switcher's handler.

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

When the page also sets `content-language`, `og:locale` or `hreflang`, or the server sends a `Content-Language` header, make them agree with `lang`.

### Set `lang` from the active locale

A site in several languages should set `lang` from the locale it is showing, not hard-code it in a shared layout. A single-page app that switches language without reloading must update `lang` when it switches.

**Next.js (App Router)**, with the locale as the first segment of the route:

```tsx
// app/[lang]/layout.tsx
export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  return (
    <html lang={lang}>
      <body>{children}</body>
    </html>
  );
}
```

With the Pages Router, the `i18n` setting in `next.config.js` sets `<html lang>` for you.

**Nuxt** with `@nuxtjs/i18n`:

```vue
<!-- app.vue -->
<script setup lang="ts">
const { locale } = useI18n();
useHead({ htmlAttrs: { lang: locale } });
</script>
```

**Angular:** `ng build --localize` writes each locale's `lang` into its own `index.html`. If your app switches language at run time, set it yourself:

```ts
import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';

export function setPageLanguage(locale: string) {
  inject(DOCUMENT).documentElement.lang = locale;
}
```

Call it from an injection context, such as a constructor.

**Astro** with i18n routing:

```astro
---
// src/layouts/Base.astro
const lang = Astro.currentLocale ?? 'en';
---
<html lang={lang}>
  <body><slot /></body>
</html>
```

**Any single-page app:** when the user picks a language, update the page language along with the text:

```js
document.documentElement.lang = newLocale; // for example 'fr' or 'pt-BR'
```

## Examples

- Barrier: [`fixtures/site/at/page-language-mismatch.html`](../../../fixtures/site/at/page-language-mismatch.html)
- Correct pattern: [`fixtures/site/at/page-language-mismatch-ok.html`](../../../fixtures/site/at/page-language-mismatch-ok.html)
- Barrier from a copied template: [`fixtures/site/at/page-language-template-copied.html`](../../../fixtures/site/at/page-language-template-copied.html) (a bike workshop's site built from an English template: every word was translated into Spanish, but `lang="en"` and `og:locale` came along unchanged), with its correct pattern [`page-language-template-copied-ok.html`](../../../fixtures/site/at/page-language-template-copied-ok.html), which says `lang="es"`
- Barriers found by the script check, one per script, each with its correct pattern (`-ok`): [Cyrillic](../../../fixtures/site/at/page-language-script-cyrillic.html), [Arabic](../../../fixtures/site/at/page-language-script-arabic.html), [Han](../../../fixtures/site/at/page-language-script-han.html), [Ethiopic](../../../fixtures/site/at/page-language-script-ethiopic.html), and a page whose only text is a short Thai greeting, too short for the detector ([`page-language-script-short.html`](../../../fixtures/site/at/page-language-script-short.html))
- Barrier found by pressing a language switcher: [`fixtures/site/at/page-language-switcher.html`](../../../fixtures/site/at/page-language-switcher.html) (a "Français" button rewrites the page in French and leaves `lang="en"`), with its correct pattern [`page-language-switcher-ok.html`](../../../fixtures/site/at/page-language-switcher-ok.html), whose switcher sets `document.documentElement.lang`
- Barriers found through the state explorer, each with its correct pattern (`-ok`), whose switcher sets `document.documentElement.lang`: a "Français" item in a collapsed "Language" menu ([`page-language-switcher-menu.html`](../../../fixtures/site/at/page-language-switcher-menu.html)), and a "Français" option in a `<select>` that rewrites the text in place ([`page-language-switcher-select.html`](../../../fixtures/site/at/page-language-switcher-select.html))
- Barrier found by the page's other claims: [`fixtures/site/at/page-language-claims.html`](../../../fixtures/site/at/page-language-claims.html) (a French welcome page marked `lang="en"`, whose `content-language`, own `hreflang` link and `og:locale` say French), with its correct pattern [`page-language-claims-ok.html`](../../../fixtures/site/at/page-language-claims-ok.html)
- Barriers found by the fallback detector, each with its correct pattern (`-ok`): a Swahili page marked `lang="en"` ([`page-language-fallback.html`](../../../fixtures/site/at/page-language-fallback.html); the correct pattern says `lang="sw"`), and an English page marked `lang="id"` ([`page-language-fallback-declared.html`](../../../fixtures/site/at/page-language-fallback-declared.html); the correct pattern is an Indonesian page)
- Barrier found by the response header: [`fixtures/site/at/page-language-header.html`](../../../fixtures/site/at/page-language-header.html) (a French welcome page marked `lang="en"`, served with `Content-Language: fr` from its `.headers.json` sidecar), with its correct pattern [`page-language-header-ok.html`](../../../fixtures/site/at/page-language-header-ok.html)
