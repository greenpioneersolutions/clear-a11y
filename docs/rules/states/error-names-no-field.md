---
id: states/error-names-no-field
title: Error message doesn't say which field is wrong
engine: engine-states
wcag: [3.3.1]
tier: needs-review
---

# Error message doesn't say which field is wrong

**Rule:** `states/error-names-no-field` · **WCAG:** 3.3.1 · **Tier:** `needs-review` · **Engine:** `engine-states`

## What it catches

A form with two or more questions shows an error message such as "Please fill the field correctly" or "You need to fix the errors on this page", but the message doesn't say which answer is wrong, and nothing else on the page does either.

The states engine looks for the message in two places:

- **After submitting the form.** The engine submits each form empty, and again with values a correct form must reject, the same way as the other form error rules (forms whose submit button is named like "Delete" or "Pay" are never submitted, and nothing is sent to the server). The message is the new text that appears outside every field's own area.
- **On a page that loads with its errors shown**, for example a form the server sent back. The message is a box in the form, or just before it, marked `role="alert"`, `aria-live="assertive"`, or with an id or class that has "error", "invalid", "validation" or "problem" in it.

The form is asked about when all of these are true:

- it has at least two questions (the radio buttons or checkboxes of one name count as one question);
- the message reads as an error: it has a word such as "error", "invalid", "wrong", "fix", "required", "must", "fill" or "correctly", and is at most 300 characters;
- no message names a field. A message names a field when it has one of the words of the field's label or of its fieldset's legend (four letters or more, leaving out filler words like "your" and "enter"), so "Name and colour cannot be empty" names "Name (required)". A short label such as "Age" must appear whole. A link to the field (`href="#id"`) counts too;
- no field is marked as wrong in any other way: no `aria-invalid="true"`, no message next to the field or linked to it with `aria-describedby` or `aria-errormessage`, no new icon next to it, no change to how it looks, and (on a page that loads with errors) no error class or error colour on the field or its wrapper.

The tier is `needs-review`, not `violation`: a message can point at a field in words the label match can't see ("the date" for a field labelled "When did it happen?"), and only a person can tell. The question the reviewer answers is whether someone can tell from the page which field is in error and what is wrong with it.

### A message that names a field two fields share, or names a field without a cause

On a page that loads with its errors shown, the rule also asks about two messages that do name a field but still leave people guessing. Forms with a single field count here.

- **The name fits more than one field.** The message names a label that two or more fields share ("Please fill in Name" on a form with a Name field under "Shipping" and another under "Billing"), it has no word of either fieldset's legend, it links to none of them, and none of them is marked as wrong in any other way. The question asks whether someone can tell which of those fields is meant. Radio buttons and checkboxes are left out: their labels are answers ("Yes", "No"), shared on purpose.
- **No cause.** The message reads as an error and points at a field (a label or legend word, the whole label without its brackets, so "age" for "Age (years)", or a link), but says nothing about what is wrong or how to fix it: no number and none of the words that state a rule, a format, a limit or an action ("must", "at least", "between", "characters", "like", "enter", "choose", "empty" and others). Words of the form's own labels and legends don't count, so "Invalid phone number" states no cause even though "number" could be one. "Invalid value for age." is asked about; "Age must be at least 1." is not. Another message on the form that names the same field and does state a cause clears it. The question asks whether the page says, in text, what is wrong with the answer or how to fix it.

These two checks read only messages a page loads with, for now. After a submit, the message text is gathered differently (outside every field's own area, in answer to values the engine typed), and the checks wait for a benchmark run there before they read it.

This rule doesn't report the same form as the other error rules:

- A field marked only by colour is reported by [`states/error-color-only`](error-color-only.md), or by [`states/error-not-in-text`](error-not-in-text.md) when no text appears at all.
- A message next to a field that isn't linked to it is reported by [`states/error-not-associated`](error-not-associated.md).
- A field that changes look with no text anywhere is also reported by engine-at's [`at/error-not-identified`](../at/error-not-identified.md).

Any of those means a field is marked, so this rule stays quiet on that form.

The message words and the label match are English only. Messages in other languages are not read, so the rule can miss a barrier there but doesn't invent one.

WCAG references: [Understanding SC 3.3.1 Error Identification](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) asks that, when an input error is detected, the item that is in error is identified and the error is described to the user in text. A message that only says that something is wrong does neither; a message that names a field but not what is wrong with it does only half, and so does a name that fits two fields. ACT rule [36b590 "Error message describes invalid form field value"](https://www.w3.org/WAI/standards-guidelines/act/rules/36b590/proposed/) fails its first, second and fifth examples for these reasons. Its fourth example, a message hidden with `aria-hidden="true"`, is [`states/error-message-hidden`](error-message-hidden.md). Techniques: [G83](https://www.w3.org/WAI/WCAG22/Techniques/general/G83) (text descriptions to identify required fields that were not completed), [G85](https://www.w3.org/WAI/WCAG22/Techniques/general/G85) (a text description when user input falls outside the required format or values) and [ARIA21](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA21) (`aria-invalid` to indicate an error field).

## Who it affects

- Screen reader users, who move from field to field. No field says it is wrong, so they have to read every answer again and guess.
- People with cognitive or learning disabilities, and anyone in a hurry, who are told something is wrong but not what.
- Screen magnifier users, who see the message or the fields but not both at once.

## How to fix

Say which field is wrong and what is wrong with it, next to the field and in the message at the top:

- Put a message next to each wrong field that says what is wrong and how to fix it. Link it with `aria-describedby` and set `aria-invalid="true"` on the field. Remove both when the answer is fixed.
- In the message at the top of the form, name each wrong field and link to it.

```html
<div role="alert">
  <h2>There is a problem</h2>
  <ul>
    <li><a href="#postcode">Enter your postcode</a></li>
  </ul>
</div>
<label for="postcode">Postcode</label>
<p id="postcode-error">Enter your postcode</p>
<input id="postcode" aria-invalid="true" aria-describedby="postcode-error" />
```

## Evidence

The finding's target is the message. Its state is the form state where the message was seen (`form-empty#<form>` or `form-invalid#<form>`), or `default` for a page that loads with the message. `evidence.data` has the message text (`errorText`), the form (`form`), each field with the names it was matched against (`fields`), how the message was found (`mode`: `submitted` or `rendered`), which case it is (`kind`: `no-field`, `ambiguous` or `no-cause`), for the last two the fields the message is about (`about`) and, after a submit, the values typed (`filled`). The screenshot is the whole form with the message shown.

## Examples

- Barrier, after submitting: [`fixtures/site/states/error-names-no-field.html`](../../../fixtures/site/states/error-names-no-field.html)
- Barrier, a page that loads with the message: [`fixtures/site/states/error-names-no-field-rendered.html`](../../../fixtures/site/states/error-names-no-field-rendered.html)
- Correct pattern: [`fixtures/site/states/error-names-no-field-ok.html`](../../../fixtures/site/states/error-names-no-field-ok.html) (a general message with a linked message next to each wrong field, and a summary that names and links each wrong field)
- Barrier, a name two fields share and a message with no cause: [`fixtures/site/states/error-message-unclear.html`](../../../fixtures/site/states/error-message-unclear.html) (the "Your age" and "Kit delivery" forms)
- Correct pattern, a message that says what the form accepts and a summary that says which Name field: [`fixtures/site/states/error-message-unclear-ok.html`](../../../fixtures/site/states/error-message-unclear-ok.html)
- External: the GOV.UK test "Errors are not identified" ([`fixtures/external/alphagov/site/tests/forms-errors-are-not-identified.html`](../../../fixtures/external/alphagov/site/tests/forms-errors-are-not-identified.html)) and ACT rule 36b590 Failed Examples 1, 2 and 5.
