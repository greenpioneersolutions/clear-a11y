---
id: states/error-suggestion-missing
title: Error message does not say how to fix the input
engine: engine-states
wcag: [3.3.3]
tier: needs-review
---

# Error message does not say how to fix the input

**Rule:** `states/error-suggestion-missing` · **WCAG:** 3.3.3 · **Tier:** `needs-review` · **Engine:** `engine-states`

## What it catches

A form rejects an answer and its error message only says that something is wrong ("Invalid date", "Phone number is not valid", "Please check this field"), although the field's own code says what it accepts. People are told they made a mistake but not how to fix it, so they guess, submit again and hope.

The states engine looks at fields whose markup states what they take:

- a `pattern` on a text, search, phone, email or URL field;
- `min` or `max` on a number, date or time field;
- `minlength` (a `maxlength` alone doesn't count: browsers stop typing at it, so an error is never about it, and many sites put one on every field);
- a `step` other than `any` on a number, date or time field;
- a type that takes one kind of value: `email`, `url`, `number`, or a date or time type;
- a text field that is a date by its label, name or `autocomplete` (the same reading [`states/format-cue-missing`](format-cue-missing.md) uses).

It reads the field's error message in two places:

- **After submitting the form with a value the field must reject.** The engine types such a value (for example `!` into a field with a pattern, `not-an-email` into an email field, or one below `min` into a number field) and submits the form, the same way as the other form error rules (forms whose submit button is named like "Delete" or "Pay" are never submitted, and nothing is sent to the server). The message is the new text in the field's own area, or the text its `aria-describedby` or `aria-errormessage` now points at. If the browser blocked the submit with its own bubble, the rule stays quiet: the bubble is the browser's text, not the page's.
- **After submitting the form empty.** The engine also submits the form with its text fields cleared, as the other form error rules do. For a field left empty, only a message that calls the value invalid or wrong without saying it is missing counts ("Invalid date of birth", "Date of birth is not valid"). A message that names the missing value ("Enter your date of birth", "Date of birth is required", "Enter a valid email address") is enough for an empty field, so it is left alone. When the invalid-value submit asks about the same field, only that finding is kept: the typed value is better evidence.
- **On a page that loads with its errors shown**, for example a form the server sent back. The message is what the field's `aria-errormessage` points at, what its `aria-describedby` points at when that is marked as an error (an id or class with "error" or "invalid" in it, or `role="alert"`), or such an error box in the field's own area, a wrapping label included.

The field is asked about when the message reads as a bare error (it has a word such as "invalid", "not valid", "a valid", "incorrect", "wrong", "error", "please check" or "doesn't match") and names nothing about the value the field expects:

- no number, `@` or date template ("DD/MM/YYYY");
- no example ("for example", "such as", "e.g.", or "like" followed by a value such as "like name@example.com");
- no range or limit ("between", "at least", "no more than", "too long", "in the past");
- no characters ("letters only", "digits", "spaces", "symbols"), no two parts of a date ("day, month and year"), no start of a web address ("https://");
- no format named in words ("in the format", "use the format").

The value typed and the field's label are taken out of the message first, so "'0' is not valid" or "Address line 2 is invalid" don't count as naming a number. A leading "Error:" (which GOV.UK forms put before every message for screen readers) doesn't make a message a bare error: "Error: Enter your email address" says what to do.

The rule stays quiet when:

- the label or hint next to the field already gives the format, an example or a range ("For example, 27/03/2027"): the fix is on screen beside the error;
- the field was left empty and the message says the value is missing or what to enter ("Enter your email address", "Email is required", "Enter a valid email address"). For a missing value, saying what is missing is the suggestion (Understanding 3.3.3 and 3.3.1), and a missing message is a 3.3.1 question. Only a message that calls an empty value "invalid", "not valid", "incorrect", "wrong", "not recognised" or "doesn't match", and has none of "required", "missing", "enter", "provide", "blank", "empty" and the like, is asked about;
- the field is a password, a one-time code or a card security code. Understanding 3.3.3 lets a form leave the suggestion out where it would weaken security.

The tier is `needs-review`: whether a message counts as a suggestion is a reading judgment, and the word lists are English only. The question names the value typed, the field, the message and what the field's code expects, and asks whether the message tells people how to fix it.

### Other rules on the same form

- [`states/error-names-no-field`](error-names-no-field.md) (3.3.1) asks whether a message says which field is wrong and what is wrong with it. On a page that loads with "Invalid value for age." it asks about the message; this rule asks about the age field. They are two questions about two requirements (describe the error, suggest the fix), so both are kept.
- [`states/error-not-associated`](error-not-associated.md) (3.3.1, 1.3.1) reports a message that isn't linked to its field. This rule still asks about the wording.
- [`states/format-cue-missing`](format-cue-missing.md) (3.3.2) asks whether the format is shown before input. A field with a pattern and no hint can get both: one about the instructions before input, one about the error after.
- With an AI provider configured, [`ai/error-clarity`](../ai/error-clarity.md) reads the wording of error messages in form-invalid states too. Its finding targets the message, this rule's targets the field.

WCAG references: [Understanding SC 3.3.3 Error Suggestion](https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html) asks that, when an input error is detected and suggestions for correction are known, the suggestions are provided to the user, unless that would put security or the purpose of the content at risk. A field with a pattern, a range or a type knows its suggestion. Techniques: [G85](https://www.w3.org/WAI/WCAG22/Techniques/general/G85) (a text description when user input falls outside the required format or values), [G177](https://www.w3.org/WAI/WCAG22/Techniques/general/G177) (suggested correction text) and [G84](https://www.w3.org/WAI/WCAG22/Techniques/general/G84) (a text description when the user provides information that is not in the list of allowed values). The GDS accessibility tool audit lists this barrier as "Error messages - no suggestion for corrections given, e.g. required format".

## Who it affects

- People with cognitive or learning disabilities, who may not work out the format from "Invalid" and give up.
- Screen reader users, who hear the message but can't scan the page for an example or a pattern to copy.
- Everyone in a hurry, who has to guess, retype and submit again.

## How to fix

Say in the message what to enter: the format, an example, the range or the length. Keep the hint before input too.

```html
<label for="appt-date">Appointment date</label>
<p class="hint" id="appt-date-hint">For example, 27/03/2027</p>
<input
  id="appt-date"
  type="text"
  inputmode="numeric"
  pattern="\d{2}/\d{2}/\d{4}"
  aria-invalid="true"
  aria-describedby="appt-date-hint appt-date-error"
/>
<p class="error" id="appt-date-error">Enter the date as DD/MM/YYYY</p>
```

Other messages that suggest the fix: "Enter an email address in the correct format, like name@example.com", "Enter a number of people from 1 to 8", "Enter a mobile number that starts with 07, like 07700 900982".

## Evidence

The finding's target is the field. Its state is `form-invalid#<form>` after a submit with a rejected value, `form-empty#<form>` after an empty submit, or `default` for a page that loads with the message. `evidence.data` has how the message was found (`mode`: `submitted` or `rendered`), the kind of constraint (`constraint`: `pattern`, `range`, `length`, `step`, `type` or `date`) and its words (`expects`), the message (`errorText`) and the elements that hold it (`errorSelector`), and the value typed (`filled`, an empty string after an empty submit) or the value the page loaded with (`value`).

## Examples

- Barrier: [`fixtures/site/states/error-suggestion-missing.html`](../../../fixtures/site/states/error-suggestion-missing.html)
- Barrier, empty submit: [`fixtures/site/wcag/3-3-3-error-suggestion.html`](../../../fixtures/site/wcag/3-3-3-error-suggestion.html) (an empty date of birth answered "Invalid date of birth.")
- Correct pattern: [`fixtures/site/states/error-suggestion-missing-ok.html`](../../../fixtures/site/states/error-suggestion-missing-ok.html)
