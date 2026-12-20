---
id: states/valid-color-only
title: Valid answer shown by colour alone
engine: engine-states
wcag: [1.4.1]
tier: needs-review
---

# Valid answer shown by colour alone

**Rule:** `states/valid-color-only` · **WCAG:** 1.4.1 · **Tier:** `needs-review` · **Engine:** `engine-states`

## What it catches

After you submit a form, a field is marked as accepted only by turning green: its border, background, outline, shadow or text colour. Nothing else says the answer was accepted. Often the wrong fields next to it turn red, so the only difference between "accepted" and "needs fixing" is green against red.

The states engine submits each form empty and with invalid values, and compares each field's look after the submit with its look before. This check runs when some text appeared on the page, like [`states/error-color-only`](error-color-only.md), and never reports a field that rule reports. A field is reported when all of these are true:

- its border, outline, background, shadow or text colour turned green, and its look before the submit had no green. A green is a hue from yellow-green to emerald where green is the strongest channel. Pale green success backgrounds count; sage greys and teal don't. A field that was green before the submit (a brand colour) isn't reported;
- it didn't also take an error colour (red, orange or amber), and it isn't `aria-invalid="true"`;
- its visible edge didn't get thicker, and no icon appeared next to it or as a background image inside it (a tick is a shape cue);
- no text appeared next to it ("Accepted", "Looks good"), and no text that appeared elsewhere names it or links to it;
- it doesn't have focus.

The tier is `needs-review`, not `likely`. [Understanding SC 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) fails whenever colour is the only visual way information is shown, but failure [F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81) names required and error fields, not accepted ones. Whether the green tells people something they need, or is decoration that a message elsewhere already covers, is for a person to decide. The finding asks that as a yes/no question.

Pages that load with fields already shown in green aren't checked.

## Who it affects

- People with red-green colour blindness, who may see the accepted and the wrong fields in the same colour.
- People with low vision or who use high contrast modes, where custom colours are often replaced.
- Screen reader users, who hear nothing about which answers were accepted.

## How to fix

Keep the green as an extra cue, and add a cue that isn't colour: a short text next to the field, such as "Accepted", or a tick icon with a text alternative.

If the green adds nothing people need, because every wrong field already has a message and the error summary names them all, answer the review question "no" or drop the green.

```html
<label for="name">Full name</label>
<input id="name" class="ok" value="Jo Bloggs" aria-describedby="name-msg" />
<p id="name-msg" class="accepted">Accepted</p>
```

## Evidence

`evidence.screenshot` is a crop of the field, taken after the submit in colour, with the same crop in grayscale to its right, so a reviewer sees what a person who sees no colour sees (`evidence.data.screenshotGrayscale` is `true`). See [grayscale evidence](chart-color-only.md#grayscale-evidence).

## Examples

- Barrier: [`fixtures/site/states/valid-color-only.html`](../../../fixtures/site/states/valid-color-only.html)
- Correct pattern: [`fixtures/site/states/valid-color-only-ok.html`](../../../fixtures/site/states/valid-color-only-ok.html)
