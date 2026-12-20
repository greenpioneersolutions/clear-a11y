---
id: at/autocomplete-missing
title: Personal data field without an autocomplete token
engine: engine-at
wcag: [1.3.5]
tier: likely
---

# Personal data field without an autocomplete token

**Rule:** `at/autocomplete-missing` · **WCAG:** 1.3.5 · **Tier:** `likely` (`needs-review` for `autocomplete="off"`) · **Engine:** `engine-at`

## What it catches

A visible, editable field that asks for the user's own data, with no autocomplete token naming its purpose: the attribute is missing, empty or `on`, on the field or inherited from its form. Text, email, phone, URL, date, password, number and month inputs, selects and textareas are read.

The purpose is worked out the way an auditor would:

1. **The group's question, for split fields.** A fieldset "Date of birth" with fields "Day", "Month" and "Year" means `bday-day`, `bday-month` and `bday-year`. "Expiry date" with "Month" and "Year" means `cc-exp-month` and `cc-exp-year`. "Phone number" with "Country code", "Area code", "Number" and "Extension" means `tel-country-code`, `tel-area-code`, `tel-national` and `tel-extension`.
2. **Title options.** A select whose options are titles (Mr, Mrs, Ms, Dr; Herr, Frau; M., Mme; Sr., Sra.) is `honorific-prefix`.
3. **The label** (or `aria-labelledby`, `aria-label`, placeholder or title), read in the field's language and then in English. Purposes: name, title, given, middle and family name, nickname or preferred name, job title, organisation, username, current and new password, email, phone and its parts, website, street address, address lines, town or city, state, county or province, postcode, country, birthday and its parts, gender, preferred language, and card name, number, type, expiry and security code.
4. **The field type:** `email`, `tel` and `password`.
5. **`name` and `id`**, only when there is no label.

Only purposes the field's type can hold count. A number field holds digits (card, postal and phone numbers, the parts of a date), a date field a birthday or expiry date, a month field an expiry date, and a URL field a web address. So "Most pages per website scan" on a number field is a setting, not the user's website, and "Company website" on a URL field is `url`, not `organization`. Text, select, textarea, email, phone and password fields can hold any purpose.

A plain "Password" label is `current-password` on a form with one password field and `new-password` when the form has two or more (sign-up and change-password forms).

### Languages

Labels are matched with word lists for English, German, French and Spanish, picked by the field's effective `lang` (the nearest `lang` attribute). Accents and case don't matter, and words are matched whole ("Nom" is not found inside "Prénom", "Land" not inside "Bundesland"). English words are tried after the page's own language, because forms in other languages often keep English words such as "E-Mail" or "Website". A field in a language with no word list gets no finding from its label rather than a guess; its type (`email`, `tel`, `password`) still counts. The word lists live in [`packages/engines/at/src/lib/input-purpose-words.ts`](../../../packages/engines/at/src/lib/input-purpose-words.ts); corrections from native speakers are welcome.

### What it skips

- Fields inside a search landmark, and labels about searching, coupons, vouchers or IP addresses.
- Fields that set up a service rather than ask about the user: an API key, access token, client secret, licence key, server URL, endpoint or webhook. 1.3.5 covers only information about the user, from the WCAG list of input purposes, so an API key in a password field is not a `current-password`.
- Custom comboboxes (`role="combobox"` or `aria-autocomplete`), which switch browser autofill off so it doesn't fight their own suggestion list.
- Fields about someone else: labels or groups that mention a recipient, friend, gift, colleague, partner, child, dependant, emergency contact, next of kin, beneficiary, employee, staff member, patient or new user (staff and admin forms about other people), with the same words in German, French and Spanish.
- One-time codes (`one-time-code`). They are not in the WCAG list of input purposes, so turning autofill off on them is fine.
- A field with an invalid token, which is left to `engine-static` (axe-core `autocomplete-valid`). A valid token that names the wrong purpose is [`at/autocomplete-wrong-purpose`](autocomplete-wrong-purpose.md).

## Who it affects

- People with memory, language or cognitive disabilities, who struggle to recall and type the same details on every site.
- People with motor disabilities, for whom typing is slow or painful.
- Users of tools that add familiar icons to fields based on their purpose.

## Tier

`likely` for a missing, empty or `on` token. The purpose comes from reading the label, which is reliable for common fields but can be wrong (a "Name" field may be a project name).

`needs-review` for `autocomplete="off"`, on the field or its form. Success criterion 1.3.5 asks that the purpose "can be programmatically determined", and `off` removes it; but some fields turn autofill off for a reason, so a person decides. The finding asks: does this field collect the user's own data, with no good reason to turn autofill off? See the [decision](../../decisions/2026-12-20-autocomplete-off-is-a-needs-review-question.md), [Understanding 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) and technique [H98](https://www.w3.org/WAI/WCAG22/Techniques/html/H98).

## How to fix

Add the matching token from the HTML autofill list. Each finding names the token it expects.

```html
<label for="email">Email address</label>
<input id="email" type="email" autocomplete="email" />
<label for="postcode">Postcode</label>
<input id="postcode" autocomplete="shipping postal-code" />
<fieldset>
  <legend>Date of birth</legend>
  <label for="dob-day">Day</label>
  <input id="dob-day" inputmode="numeric" autocomplete="bday-day" />
  <label for="dob-month">Month</label>
  <input id="dob-month" inputmode="numeric" autocomplete="bday-month" />
  <label for="dob-year">Year</label>
  <input id="dob-year" inputmode="numeric" autocomplete="bday-year" />
</fieldset>
```

## Examples

- Barrier: [`fixtures/site/wcag/1-3-5-input-purpose.html`](../../../fixtures/site/wcag/1-3-5-input-purpose.html)
- Correct pattern: [`fixtures/site/wcag/1-3-5-input-purpose-ok.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-ok.html)
- More purposes, split fields, password and number fields: [`1-3-5-input-purpose-more.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-more.html) and [`1-3-5-input-purpose-more-ok.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-more-ok.html)
- `autocomplete="off"` (needs-review): [`1-3-5-input-purpose-off.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-off.html) and [`1-3-5-input-purpose-off-ok.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-off-ok.html) (a one-time code with `off` stays quiet)
- Settings fields that are not about the user (stay quiet): [`1-3-5-input-purpose-settings-ok.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-settings-ok.html)
- German, French and Spanish labels: [`1-3-5-input-purpose-de.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-de.html), [`-fr`](../../../fixtures/site/wcag/1-3-5-input-purpose-fr.html) and [`-es`](../../../fixtures/site/wcag/1-3-5-input-purpose-es.html), each with an `-ok` page
