---
id: at/autocomplete-conflict
title: Autocomplete tokens contradict each other
engine: engine-at
wcag: [1.3.5]
tier: likely
---

# Autocomplete tokens contradict each other

**Rule:** `at/autocomplete-conflict` · **WCAG:** 1.3.5 · **Tier:** `likely` (`needs-review` for two fields with the same token, and for a missing part with no candidate field next to it) · **Engine:** `engine-at`

## What it catches

Fields in one form or group whose autocomplete tokens can't all be right. Each token may be valid on its own, but together they show that one of them names the wrong purpose (failure [F107](https://www.w3.org/WAI/WCAG22/Techniques/failures/F107)):

- **Shipping and billing mixed in one group.** A fieldset "Billing address" whose street and town are `billing` but whose postcode is `shipping`. The group's question ("Delivery address", "Billing address", in English, German, French, Spanish, Italian or Portuguese) decides which is right; when it says neither, most of the group's fields do. Separate shipping and billing groups in one form are fine.
- **A split field with a part missing.** `cc-exp-month` with no `cc-exp-year`, `bday-day` without `bday-month` and `bday-year`, or `tel-local-prefix` without `tel-local-suffix`, in the same form, section and mode. A month and year of birth may stand alone. It is reported only when a field next to the part has no token and could be the missing part; a form that simply doesn't ask for it is not a barrier.
- **The whole token next to its parts.** A "Year" field with `cc-exp` next to a "Month" field with `cc-exp-month`: autofill puts "MM/YY" into the year.
- **Two fields claiming one purpose.** Two fields in one form with exactly the same token, section, mode and contact word, so autofill puts the same value in both. Confirmation fields ("Confirm email", "Repeat password", and the same words in German, French, Spanish, Italian and Portuguese) and pairs of `new-password` fields are skipped.

A field that [`at/autocomplete-missing`](autocomplete-missing.md) or [`at/autocomplete-wrong-purpose`](autocomplete-wrong-purpose.md) already reports gets no second finding here, and a missing part that `at/autocomplete-missing` already reports on its own field is not reported again. Invalid tokens are left to [`static/autocomplete-valid`](../static/autocomplete-valid.md).

## Who it affects

- People with memory, language or cognitive disabilities who rely on autofill: the browser puts their delivery postcode into the billing address, or the full expiry date into the year, and they have to notice and fix it.
- People with motor disabilities, for whom retyping is slow or painful.

## Tier

`likely` for mixed shipping and billing tokens, for a whole token next to its parts, and for a missing part when an untokened field in the same fieldset is probably that part.

`needs-review` for two fields with the same token: two phone fields can both be phones, so a person decides, with the question "Do these fields ask for the same tel?". Also `needs-review` for a missing part when the only untokened fields are elsewhere in the form, with the question "Is one of the other fields in this form the cc-exp-year?". See [Understanding 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html).

## How to fix

Give every field in a group the same `shipping` or `billing` word, give each part of a split field its own part token, and tell repeated fields apart with `section-*`, `home`, `work` or `mobile`:

```html
<fieldset>
  <legend>Billing address</legend>
  <label for="bill-street">Street address</label>
  <input id="bill-street" autocomplete="billing street-address" />
  <label for="bill-postcode">Postcode</label>
  <input id="bill-postcode" autocomplete="billing postal-code" />
</fieldset>
<fieldset>
  <legend>Expiry date</legend>
  <label for="exp-month">Month</label>
  <input id="exp-month" inputmode="numeric" autocomplete="cc-exp-month" />
  <label for="exp-year">Year</label>
  <input id="exp-year" inputmode="numeric" autocomplete="cc-exp-year" />
</fieldset>
<label for="work-phone">Work phone</label>
<input id="work-phone" type="tel" autocomplete="work tel" />
<label for="mobile-phone">Mobile phone</label>
<input id="mobile-phone" type="tel" autocomplete="mobile tel" />
```

## Examples

- Barrier: [`fixtures/site/at/autocomplete-conflict.html`](../../../fixtures/site/at/autocomplete-conflict.html) (a `shipping` postcode in the billing address, and `cc-exp` on the expiry year next to `cc-exp-month`)
- Correct pattern: [`fixtures/site/at/autocomplete-conflict-ok.html`](../../../fixtures/site/at/autocomplete-conflict-ok.html) (separate delivery and billing groups, work and mobile phones, both expiry parts, and confirmation fields)
