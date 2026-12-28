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
2. **Title options.** A select whose options are titles (Mr, Mrs, Ms, Dr; Herr, Frau; M., Mme; Sr., Sra.; Sig., Sig.ra) is `honorific-prefix`.
3. **The label** (or `aria-labelledby`, `aria-label`, placeholder or title), read in the field's language and then in English. Purposes: name, title, given, middle and family name, nickname or preferred name, job title, organisation, username, current and new password, email, phone and its parts, website, street address, address lines, town or city, state, province, region or prefecture, postcode, country, birthday and its parts, gender, preferred language, and card name, number, type, expiry and security code.
4. **The field type:** `email`, `tel` and `password`.
5. **`name` and `id`**, only when there is no label.

Only purposes the field's type can hold count. A number field holds digits (card, postal and phone numbers, the parts of a date), a date field a birthday or expiry date, a month field an expiry date, and a URL field a web address. So "Most pages per website scan" on a number field is a setting, not the user's website, and "Company website" on a URL field is `url`, not `organization`. Text, select, textarea, email, phone and password fields can hold any purpose.

A plain "Password" label is `current-password` on a form with one password field and `new-password` when the form has two or more (sign-up and change-password forms).

Two purposes also depend on the rest of the form:

- **Expiry dates.** "Date of expiry" or a fieldset "Expiry date" with "Month" and "Year" is a card expiry (`cc-exp`, `cc-exp-month`, `cc-exp-year`) only in a card context: the label or group names the card or the payment ("Card expiry date", "Payment card"), or the same form has another card field (card number, security code, name on card or card type). A label or group that names a document (a passport, a driving licence, a visa, an ID card, a permit, a policy or a membership, with the same words in German, French, Spanish, Dutch, Italian and Portuguese) is never a card expiry. So the "Date of expiry" next to "Passport number" on a passport form gets no finding: a passport's expiry date is not in the WCAG list of input purposes.
- **A lone "Country".** A short country label ("Country", "Land", "Pays") on the only field in its form that asks for personal data picks something, such as which stores to show or which site to visit; it doesn't ask for the user's address. It gets no finding. Next to an address, a name or any other personal-data field it is the user's `country`, and a longer question ("Which country do you live in?") always is.

### Fields inside web components

Fields inside open shadow roots are read too, so a `<my-input>` component's inner `<input>` is checked like any other field. Its label comes from inside the component (a `<label>` there, including text slotted in from the page), or, when it has none, from the component itself (a `<label for>` that points at the component, its `aria-label`, or a `label` attribute). The field is still inside the page's fieldset, form, search landmark and `lang`. The finding's selector goes through the shadow root: `#email >>> #field`.

A token on the component that never reaches the inner field is reported too. `<my-input autocomplete="email">` gives the browser nothing when the component doesn't copy the attribute to its `<input>`: the browser fills only the real field. When a one-field component has a token and its field has none (or `off`), the finding is `likely`, names the component and its token, and expects that token if the label says nothing more specific. Closed shadow roots can't be read from the page and are skipped.

### Languages

Labels are matched with word lists for English, German, French, Spanish, Dutch, Italian, Portuguese, Arabic and Hebrew, picked by the field's effective `lang` (the nearest `lang` attribute). Accents and case don't matter, and words are matched whole ("Nom" is not found inside "Prénom", "Land" not inside "Bundesland"). Arabic labels match with or without vowel marks and the hamza on alef ("الأول" and "الاول"), and with or without the article "ال"; Hebrew labels match without vowel points, and "דוא״ל" with gershayim or a straight quote. When the field's language is English or not given, a label in Arabic or Hebrew letters is read with that list too. English words are tried after the page's own language, because forms in other languages often keep English words such as "E-Mail" or "Website". Italian "Nome" on its own is the given name, because Italian forms pair it with "Cognome". The Portuguese list covers Brazil and Portugal ("Celular" and "Telemóvel", "CEP" and "Código postal", "Senha" and "Palavra-passe"); "Apelido" on its own gets no guess, because it is a surname in Portugal and a nickname in Brazil. A field in a language with no word list gets no finding from its label rather than a guess; its type (`email`, `tel`, `password`) still counts. The word lists live in [`packages/engines/at/src/lib/input-purpose-words.ts`](../../../packages/engines/at/src/lib/input-purpose-words.ts); corrections from native speakers are welcome.

### What it skips

- Fields inside a search landmark, and labels about searching, coupons, vouchers or IP addresses.
- Fields that set up a service rather than ask about the user: an API key, access token, client secret, licence key, server URL, endpoint or webhook. 1.3.5 covers only information about the user, from the WCAG list of input purposes, so an API key in a password field is not a `current-password`.
- Custom comboboxes (`role="combobox"` or `aria-autocomplete`), which switch browser autofill off so it doesn't fight their own suggestion list.
- Fields about someone else: labels or groups that mention a recipient, friend, gift, colleague, partner, child, dependant, emergency contact, next of kin, beneficiary, claimant, employee, staff member, patient or new user (staff and admin forms about other people), with the same words in German, French, Spanish, Dutch, Italian, Portuguese, Arabic and Hebrew. [Understanding 1.3.5](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) limits the criterion to fields that collect information about the user. On a benefit or claim form, "Claimant's surname" or "Claimant's date of birth" asks about the person claiming, who is often not the person filling the form in (an appointee or an adviser), so those fields get no finding.
- A field labelled only "County" (or "County (optional)"), because no autofill token fits it. `address-level1` is the top-level area of an address: a US state, a Canadian province, a Japanese prefecture. In a UK address the HTML standard makes `address-level1` the post town, not the county, and UK counties have no token of their own. GOV.UK's address pattern gives its county field no `autocomplete` either. A label that offers the top-level area as well ("State or county", "County / Province") still expects `address-level1`. A `name` or `id` such as `address-county` points to no purpose either. Counties that are the top level of an address (Ireland's, for example) are not read from the rest of the form yet, so those fields get no finding. [Understanding 1.3.5](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) covers only the input purposes in the WCAG list, and each of those is an HTML autofill token, so a field with no token to give is outside it.
- One-time codes (`one-time-code`). They are not in the WCAG list of input purposes, so turning autofill off on them is fine.
- A field with an invalid token, which is left to `engine-static` ([`static/autocomplete-valid`](../static/autocomplete-valid.md)). A valid token that names the wrong purpose is [`at/autocomplete-wrong-purpose`](autocomplete-wrong-purpose.md), and tokens that contradict each other are [`at/autocomplete-conflict`](autocomplete-conflict.md).

The repo layer runs the same decisions on source code: see [Input purpose in source](../repo/input-purpose.md).

## Who it affects

- People with memory, language or cognitive disabilities, who struggle to recall and type the same details on every site.
- People with motor disabilities, for whom typing is slow or painful.
- Users of tools that add familiar icons to fields based on their purpose.

## Tier

`likely` for a missing, empty or `on` token. The purpose comes from reading the label, which is reliable for common fields but can be wrong (a "Name" field may be a project name).

`needs-review` for `autocomplete="off"`, on the field or its form (but `likely` when the field's web component names a purpose itself, as above). Success criterion 1.3.5 asks that the purpose "can be programmatically determined", and `off` removes it; but some fields turn autofill off for a reason, so a person decides. The finding asks: does this field collect the user's own data, with no good reason to turn autofill off? See the [decision](../../decisions/2026-12-20-autocomplete-off-is-a-needs-review-question.md), [Understanding 1.3.5 Identify Input Purpose](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html) and technique [H98](https://www.w3.org/WAI/WCAG22/Techniques/html/H98).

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
- Search, project, gift and invite fields that are not about the user (stay quiet): [`1-3-5-input-purpose-not-personal-ok.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-not-personal-ok.html)
- A store finder's lone Country select, a passport's date of expiry and a one-time code split into boxes (stay quiet): [`at/input-purpose-context-ok.html`](../../../fixtures/site/at/input-purpose-context-ok.html)
- Web components: [`at/autocomplete-shadow.html`](../../../fixtures/site/at/autocomplete-shadow.html) (a component token that never reaches its input, and inputs with no token in open shadow roots) and [`at/autocomplete-shadow-ok.html`](../../../fixtures/site/at/autocomplete-shadow-ok.html) (the component passes its token on)
- German, French and Spanish labels: [`1-3-5-input-purpose-de.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-de.html), [`-fr`](../../../fixtures/site/wcag/1-3-5-input-purpose-fr.html) and [`-es`](../../../fixtures/site/wcag/1-3-5-input-purpose-es.html), each with an `-ok` page
- Italian and Portuguese labels: [`1-3-5-input-purpose-it.html`](../../../fixtures/site/wcag/1-3-5-input-purpose-it.html) and [`-pt`](../../../fixtures/site/wcag/1-3-5-input-purpose-pt.html), each with an `-ok` page (they also carry the whole-or-part cases of [`at/autocomplete-wrong-purpose`](autocomplete-wrong-purpose.md))
