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

A form field in error is marked only by turning red, orange or amber: its border, background, outline, shadow or text colour. The page may show a general message such as "Some answers need fixing", but nothing other than the colour says _which_ field is wrong.

The states engine finds this in two places:

- **After submitting a form.** The engine submits each form empty and with invalid values, and compares each field's look after the submit with its look before. This check runs when some text appeared on the page. When no text appeared at all, [`states/error-not-in-text`](error-not-in-text.md) reports the field instead, so the two rules never report the same field.
- **On a page that loads with its errors shown**, for example a form the server sent back. Fields shown in an error colour are compared with the most common look among the other fields of the same kind in the same form. This only runs when the page shows some sign of an error state: the field is `aria-invalid="true"`, the field or its parent element has a class or id containing `error` or `invalid`, or an alert (`role="alert"`, `aria-live="assertive"`) with text is visible inside the form or before it.

A field is reported when all of these are true:

- its border, outline, background, shadow or text colour turned to an error colour that the valid look doesn't have. Error colours are:
  - a **red**, from pink to orange-red, that is clearly more red than green or blue. Pale pink backgrounds count;
  - an **orange or amber**, up to the point where amber turns yellow, that is saturated and not pale. Pale orange warning backgrounds count; tan, brown, cream and the yellow of focus styles don't.

  Greys, blues, purples, teals and greens are not error colours. Colours written as `rgb()`, `oklch()`, `oklab()` or `color(srgb …)` are read. Because the error look is compared with the field's own valid look, a brand colour the field always has (an orange border on every field, say) is never counted as an error;

- its visible edge (border, outline and shadow spread together) didn't get thicker. A thicker border, or an outline or ring that wasn't there before, is a change of shape, not only of colour. A ring that keeps its width and only changes to an error colour still counts;
- there is no icon (an image, `svg`, `role="img"` or CSS generated content) next to the field or as a background image inside it. After a submit only a new icon counts; on a page that loads with errors, any icon next to the field does;
- no text identifies it:
  - no text next to the field. After a submit, that's text that appeared in the field's own container or label. On a page that loads with errors, it's any text in the container other than the label, or a label made of more than one piece of text;
  - no text elsewhere names it or links to it. After a submit, that's any text that appeared. On a page that loads with errors, it's the text of alerts and of boxes whose class or id says error, summary, problem, alert, message, notice, validation or feedback. A text names a field when it contains one of the label's words of four letters or more (filler words like "your" and "enter" don't count), so "Email is required" names "Email address". A link to the field (`href="#id"`) also counts;
  - it isn't `aria-invalid="true"` with `aria-describedby` or `aria-errormessage` pointing at visible text;
- it doesn't have focus (focus styles change colours too, often to a brand colour).

On a page that loads with errors, two kinds of field that fail the browser's own validation are skipped. The first is any such field in a form without `novalidate`, because the browser describes those in its own message when the form is submitted. The second is any such field in a `novalidate` form with no error sign of its own, because CSS like `input:invalid` paints empty required fields red before anyone has typed.

The tier is `likely`, not `violation`. Red, orange and amber are strong signs of an error, but the engine can't be certain what a colour means.

A field that turns green after a submit, to mark the answer as accepted, is not an error. When green is the only thing that marks it, [`states/valid-color-only`](valid-color-only.md) asks a person to review it.

The engine only looks at the control itself (`input`, `select`, `textarea`). Labels shown in a colour to mean "required", and other content that uses colour alone, are judged by the AI layer's [`ai/color-only`](../ai/color-only.md) judge, which never reports the control.

WCAG references: [Understanding SC 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) fails when colour is the only visual way information is shown. This is failure [F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81), identifying required or error fields using colour differences only. [Understanding SC 3.3.1 Error Identification](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) requires the field in error to be identified and the error described to the user in text.

## Who it affects

- People with colour blindness, who may not see the red or orange at all, or can't tell it from green.
- People with low vision or who use high contrast modes, where custom colours are often replaced.
- Screen reader users, who hear nothing about the error when they reach the field.

They see or hear that something is wrong, but can't tell which field to fix.

## How to fix

Keep the colour as an extra cue, and identify every field in error in text:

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

## Evidence

`evidence.screenshot` is a crop of the field, taken while the error shows in colour, with the same crop in grayscale to its right, so a reviewer sees what a person who sees no colour sees (`evidence.data.screenshotGrayscale` is `true`). See [grayscale evidence](chart-color-only.md#grayscale-evidence).

## Examples

- Barrier, after submitting: [`fixtures/site/states/error-color-only.html`](../../../fixtures/site/states/error-color-only.html)
- Barrier, page loads with errors: [`fixtures/site/states/error-color-only-rendered.html`](../../../fixtures/site/states/error-color-only-rendered.html)
- Barrier, errors marked only in orange: [`fixtures/site/states/error-color-only-amber.html`](../../../fixtures/site/states/error-color-only-amber.html)
- Correct pattern, error summary that names each field: [`fixtures/site/states/error-color-only-ok.html`](../../../fixtures/site/states/error-color-only-ok.html)
- Correct pattern, general message plus text next to each field: [`fixtures/site/states/error-color-only-inline-ok.html`](../../../fixtures/site/states/error-color-only-inline-ok.html)
- Correct pattern, page loads with errors named in text: [`fixtures/site/states/error-color-only-rendered-ok.html`](../../../fixtures/site/states/error-color-only-rendered-ok.html)
- Correct pattern, an orange brand colour on focus and on a highlighted field: [`fixtures/site/states/error-color-only-brand-ok.html`](../../../fixtures/site/states/error-color-only-brand-ok.html)
