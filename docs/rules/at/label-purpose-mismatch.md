---
id: at/label-purpose-mismatch
title: Field label doesn't say what its code says it is for
engine: engine-at
wcag: [2.4.6]
tier: needs-review
---

# Field label doesn't say what its code says it is for

**Rule:** `at/label-purpose-mismatch` · **WCAG:** 2.4.6 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A field whose code says clearly what it is for, while its short label says nothing of the kind: "Menu" on a first name field, "Info:" on a date of birth ([ACT cc0f0a](https://www.w3.org/WAI/standards-guidelines/act/rules/cc0f0a/) failed examples 1 to 3 and 6).

The purpose in the code comes from the same detection as [`at/autocomplete-missing`](autocomplete-missing.md):

- an autocomplete token for a name, user name, password, one-time code, email, phone, birth date, postcode or card detail; or
- for first, middle and last names and birth dates only, the field's `name` or `id` ("fname", "lname", "dob", "birthdate"). Other names and ids are too loose: an id like "mobile-search" or "email-subject" names a purpose word without asking for it.

The field is reported only when its label:

- is short (at most three words) and has letters: longer labels describe the field in their own words, and labels with no words are [`at/label-no-text`](label-no-text.md);
- names no purpose itself, in the field's language or English. A label that names a different purpose (a "Phone" label with `autocomplete="email"`) is [`at/autocomplete-wrong-purpose`](autocomplete-wrong-purpose.md);
- sits in no group whose question names the same purpose. A field labelled only by its part takes its purpose from the fieldset legend or group name: "Digit 1" with `autocomplete="one-time-code"` under the legend "Code from your text message" is one box of the code, so nothing is reported;
- is in a language we have purpose words for: Arabic, Dutch, English, French, German, Hebrew, Italian, Portuguese or Spanish (see [Languages](#languages));
- uses no word of the purpose ("Display name" fits `name`, "Pairing code" fits `one-time-code`), and isn't a day, month, year or phone part;
- isn't about someone else ("Recipient") or a service setting ("API key").

Search fields are skipped.

## Languages

The rule decides that a label names nothing, so it only judges labels it can read. The language is the field's effective `lang` (the nearest `lang` attribute):

- **A language with a word list** (Arabic, Dutch, English, French, German, Hebrew, Italian, Portuguese, Spanish): the label is read with that list and then with English, because forms in other languages often keep English words. "الرمز البريدي" on a field with `autocomplete="postal-code"` in a `lang="ar"` page names the purpose, so nothing is reported.
- **No `lang` given:** the label is read with every list, and a purpose word in any of them counts. A label with Arabic or Hebrew letters is read with that list even when the page says `lang="en"`.
- **A language with no word list** (`lang="ja"`, `lang="pl"`, `lang="fa"`), or a label with letters in a script no list is written in (Cyrillic, Greek, Chinese, Japanese, Thai and others): nothing is reported. The label may name the purpose in words we don't know.

The word lists live in [`packages/engines/at/src/lib/input-purpose-words.ts`](../../../packages/engines/at/src/lib/input-purpose-words.ts); corrections from native speakers are welcome.

## Who it affects

- People with cognitive disabilities, and anyone, who read "Menu" or "Info" and don't know what to enter.
- Screen reader users, who hear only the label.
- Voice control users, who say the label to reach the field.

## Tier

`needs-review`. [Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) asks that a label describe the purpose of its control. The code may be wrong instead of the label (a field renamed and its old `name` kept), and the layout may make the purpose clear, so a person answers: "Does the label tell people what to enter in this field?"

## How to fix

Make the label say what to enter. If the label is right and the code is wrong, fix the autocomplete token or the name.

```html
<!-- before -->
<label for="fname">Menu</label>
<input id="fname" name="fname" />
<!-- after -->
<label for="fname">First name</label>
<input id="fname" name="fname" autocomplete="given-name" />
```

## Examples

- Barrier: [`fixtures/site/at/label-purpose-mismatch.html`](../../../fixtures/site/at/label-purpose-mismatch.html)
- Correct pattern: [`fixtures/site/at/label-purpose-mismatch-ok.html`](../../../fixtures/site/at/label-purpose-mismatch-ok.html)
- A one-time code in boxes labelled "Digit 1" to "Digit 4", named by their legend (stays quiet): [`fixtures/site/at/input-purpose-context-ok.html`](../../../fixtures/site/at/input-purpose-context-ok.html)
