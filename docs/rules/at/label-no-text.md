---
id: at/label-no-text
title: Field label has no words
engine: engine-at
wcag: [2.4.6]
tier: likely
---

# Field label has no words

**Rule:** `at/label-no-text` · **WCAG:** 2.4.6 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A field whose label, from `<label>`, `aria-labelledby` or `aria-label`, has no words:

- **Only symbols:** "\*", ":", "-", an arrow or an emoji. Often the real label sits next to the field as plain text, and only the required marker was put in the `<label>`.
- **Only a number:** "1", "#2", "(3)". Often the question the number refers to is somewhere else on the page.

Not reported:

- Fields with no label at all: [`at/field-no-label`](field-no-label.md), or axe-core's `label` rule.
- Fields named only by their placeholder or title: [`at/placeholder-only-label`](placeholder-only-label.md).
- Radio buttons and checkboxes labelled with a number ("1" to "5" on a rating scale): the group's question gives the number its meaning, and a missing question is [`at/group-not-labelled`](group-not-labelled.md). Symbol options inside a named group (a star rating in a fieldset) are not reported either.
- Text fields labelled with a number inside a named group or a table row whose header says what they are.

## Who it affects

- Screen reader users hear "star, edit text" or "1, edit text" and nothing about what to enter.
- Voice control users have no word to say to reach the field.
- Everyone else depends on whatever text happens to sit near the field.

## Tier

`likely`. A label with no words can't describe the field's purpose, which [Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) asks of every label. It is not a `violation` because the code can't always tell whether nearby text or the layout already says what the field is for.

## How to fix

Put the words in the label, and keep the required marker or number next to them:

```html
<!-- before -->
<span>Email address</span>
<label for="email">*</label>
<input id="email" type="email" autocomplete="email" required />
<!-- after -->
<label for="email">Email address *</label>
<input id="email" type="email" autocomplete="email" required />
```

For numbered questions, label each field with its question ("What should we sell next?"), or put the number and the question together ("2. What should we sell next?").

## Examples

- Barrier: [`fixtures/site/at/label-no-text.html`](../../../fixtures/site/at/label-no-text.html)
- Correct pattern: [`fixtures/site/at/label-no-text-ok.html`](../../../fixtures/site/at/label-no-text-ok.html)
