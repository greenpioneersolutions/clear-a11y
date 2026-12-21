---
id: at/autocomplete-wrong-purpose
title: Autocomplete token names the wrong purpose
engine: engine-at
wcag: [1.3.5]
tier: likely
---

# Autocomplete token names the wrong purpose

**Rule:** `at/autocomplete-wrong-purpose` · **WCAG:** 1.3.5 · **Tier:** `likely` (`needs-review` when only code points to the purpose) · **Engine:** `engine-at`

## What it catches

A field with a valid autocomplete token that names a different purpose from the one the field asks for. This is WCAG failure [F107](https://www.w3.org/WAI/WCAG22/Techniques/failures/F107): for example `autocomplete="email"` on a "Phone number" field, first and last name tokens swapped, or `address-level2` (town) on a "Postcode" field.

The field's purpose is worked out the same way as [`at/autocomplete-missing`](autocomplete-missing.md): the group's question for split fields, title options, the label in the field's language (English, German, French, Spanish, Dutch, Arabic or Hebrew) and then in English, the field type, and `name`/`id` when there is no label. Only the field name of the token is compared; section and contact tokens such as `shipping`, `billing`, `home` and `work` are not.

Tokens that fit the purpose are not reported:

- A whole and its parts: a "Full name" field with `given-name`, a "Date of birth" field with `bday`, a "Birthday day" field with `bday-day`, an "Address" field with `address-line1`.
- `username` on an email or phone field that people sign in with, which password managers need.
- `current-password` or `new-password` on a field labelled just "Password".
- `name` on a "Name on card" field, and `country-name` on a "Country" field.

Fields about someone else are skipped, and a label in a language we have no word list for gives no purpose unless English words in it name one, as in `at/autocomplete-missing`. Axe-core's `autocomplete-valid` checks that a token is valid; it can't tell that a valid token names the wrong purpose.

## Who it affects

- People with memory, language or cognitive disabilities who rely on autofill: the browser fills in the wrong data and they have to notice and fix it.
- People with motor disabilities, for whom retyping is slow or painful.
- Users of tools that add icons from the token, who see the wrong icon.

## Tier

`likely` when the purpose comes from what people read: the label, the group's question or the select's options. `needs-review` when only the field type or its `name`/`id` points to a purpose (for example `type="tel"` with the label "Contact" and `autocomplete="email"`), with the question "Does this field ask for the user's tel, not their email?". Also `needs-review` when the field's language has no word list (`lang="it"`) and English words in its label name the purpose: the same letters may mean something else in that language. See [Understanding 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html).

## How to fix

Use the token that matches what the field asks for, keeping any section or contact token that applies:

```html
<label for="phone">Work phone number</label>
<input id="phone" type="tel" autocomplete="work tel" />
<label for="first-name">First name</label>
<input id="first-name" autocomplete="given-name" />
<label for="last-name">Last name</label>
<input id="last-name" autocomplete="family-name" />
```

## Examples

- Barrier: [`fixtures/site/at/autocomplete-wrong-purpose.html`](../../../fixtures/site/at/autocomplete-wrong-purpose.html)
- Correct pattern: [`fixtures/site/at/autocomplete-wrong-purpose-ok.html`](../../../fixtures/site/at/autocomplete-wrong-purpose-ok.html)
