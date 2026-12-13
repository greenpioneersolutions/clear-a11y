---
id: states/error-color-only
title: Form error shown by colour alone
engine: engine-states
wcag: [1.4.1, 3.3.1]
tier: likely
---

# Form error shown by colour alone

**Rule:** `states/error-color-only` · **WCAG:** 1.4.1, 3.3.1 · **Tier:** `likely` · **Engine:** `engine-states`

## What it catches

A form field in error is marked only by turning red: its border, background, outline, shadow or text colour. The page may show a general message such as "Some answers need fixing", but nothing other than the colour says _which_ field is wrong.

The states engine finds this in two places:

- **After submitting a form.** The engine submits each form empty and with invalid values, and compares each field's look after the submit with its look before. This check runs when some text appeared on the page. When no text appeared at all, [`states/error-not-in-text`](error-not-in-text.md) reports the field instead, so the two rules never report the same field.
- **On a page that loads with its errors shown**, for example a form the server sent back. Fields shown in red are compared with the other fields of the same kind in the same form. This only runs when the page shows some sign of an error state: the field is `aria-invalid="true"`, the field or its wrapper has an `error` or `invalid` class or id, or an alert (`role="alert"`, `aria-live="assertive"`) with text is visible.

A field is reported when all of these are true:

- its look turned to an error colour (a red, from pink to orange-red, not grey) that the valid look doesn't have;
- its visible edge didn't get thicker, which would be a cue other than colour;
- no icon appeared next to it or inside it;
- no text identifies it: no message next to the field, no text elsewhere on the page that names its label or links to it (an error summary entry), and it isn't `aria-invalid="true"` with `aria-describedby` or `aria-errormessage` pointing at visible text;
- it doesn't have focus (focus styles change colours too).

Fields that fail the browser's own validation in a form without `novalidate` are skipped on a page that loads with errors: the browser describes those in its own message when the form is submitted.

The tier is `likely`, not `violation`. Red is a strong sign of an error, but the engine can't be certain what a colour means.

The engine only looks at the control itself (`input`, `select`, `textarea`). Labels shown in a colour to mean "required", and other content that uses colour alone, are judged by the AI layer's [`ai/color-only`](../ai/color-only.md) judge, which never reports the control.

WCAG references: [Understanding SC 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) fails when colour is the only visual way information is shown. This is failure [F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81), identifying required or error fields using colour differences only. [Understanding SC 3.3.1 Error Identification](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) requires the field in error to be identified and the error described to the user in text.

## Who it affects

- People with colour blindness, who may not see the red at all.
- People with low vision or who use high contrast modes, where custom colours are often replaced.
- Screen reader users, who hear nothing about the error when they reach the field.

They see or hear that something is wrong, but can't tell which field to fix.

## How to fix

Keep the red as an extra cue, and identify every field in error in text:

- Put a message next to the field that says what is wrong and how to fix it. Link it with `aria-describedby` and set `aria-invalid="true"` on the field.
- For longer forms, add an error summary at the top that names each wrong field and links to it.

```html
<div role="alert">
  <h2>There is a problem</h2>
  <ul>
    <li><a href="#postcode">Enter a postcode</a></li>
  </ul>
</div>
<label for="postcode">Postcode</label>
<p id="postcode-msg" class="error">Enter a postcode</p>
<input id="postcode" class="error" aria-invalid="true" aria-describedby="postcode-msg" />
```

## Examples

- Barrier, after submitting: [`fixtures/site/states/error-color-only.html`](../../../fixtures/site/states/error-color-only.html)
- Barrier, page loads with errors: [`fixtures/site/states/error-color-only-rendered.html`](../../../fixtures/site/states/error-color-only-rendered.html)
- Correct pattern, error summary that names each field: [`fixtures/site/states/error-color-only-ok.html`](../../../fixtures/site/states/error-color-only-ok.html)
- Correct pattern, general message plus text next to each field: [`fixtures/site/states/error-color-only-inline-ok.html`](../../../fixtures/site/states/error-color-only-inline-ok.html)
- Correct pattern, page loads with errors named in text: [`fixtures/site/states/error-color-only-rendered-ok.html`](../../../fixtures/site/states/error-color-only-rendered-ok.html)
