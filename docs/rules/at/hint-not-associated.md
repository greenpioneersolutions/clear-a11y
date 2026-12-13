---
id: at/hint-not-associated
title: Field hint not linked to its field
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Field hint not linked to its field

**Rule:** `at/hint-not-associated` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Text next to a form field that reads like a hint, when the field doesn't reference it with `aria-describedby` (or `aria-labelledby`). The rule looks at each visible text field, menu and text area:

1. It finds the field's own group: the largest element around it that holds no other field, at most three levels up (a form row, a `<div class="form-group">`, or a form with one field). The group never goes past a form, fieldset or search box, and never reaches a page header, navigation, footer or dialog.
2. In that group, it reads the blocks of text (not a menu's options) outside the field's `<label>`, within about three lines above or below the field. Legends, buttons, links, error messages and live regions are skipped.
3. It reports the field when one of those blocks reads like a hint and the field doesn't reference it. Hint wording: "for example", "e.g.", "format", "must be/contain/include", "should be", a number of characters, digits, letters or words ("at least 8 characters", "between 3 and 20 characters", "4 digits"), "DD/MM/YYYY", "you'll find it on", "it's on your", "as it appears on", "we'll only use".

A hint inside the `<label>` is part of the field's name and isn't reported. Checkboxes and radio buttons are left out: their hints usually belong to the whole group. Up to 10 per page.

## Who it affects

Sighted users read the hint while they fill in the field. Screen reader users move from field to field with Tab and hear the field's name and description, not the text around it, so they miss the format or the rule and get an error after submitting.

## Tier

Wording is only a clue: the text may describe the whole form, or it may already be read in another way. [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) asks for the relationship between a field and its instructions to be programmatic (technique [ARIA1](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA1)), and only a person can confirm the text is this field's hint, so the rule is `needs-review`. It asks: "Does this text explain what to enter in this field?"

## Evidence

`evidence.data` has the hint text, its selector and the field's current `aria-describedby`.

## How to fix

Give the hint an `id` and list it in the field's `aria-describedby`:

```html
<!-- before -->
<label for="postcode">Postcode</label>
<p class="hint">For example, AB1 2CD</p>
<input id="postcode" name="postcode" />
<!-- after -->
<label for="postcode">Postcode</label>
<p class="hint" id="postcode-hint">For example, AB1 2CD</p>
<input id="postcode" name="postcode" aria-describedby="postcode-hint" />
```

A field can reference several elements: `aria-describedby="postcode-hint postcode-error"`.

## Examples

- Barrier: [`fixtures/site/at/hint-not-associated.html`](../../../fixtures/site/at/hint-not-associated.html)
- Correct pattern: [`fixtures/site/at/hint-not-associated-ok.html`](../../../fixtures/site/at/hint-not-associated-ok.html)
