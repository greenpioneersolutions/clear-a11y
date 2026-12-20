---
id: at/field-no-label
title: Field with no label and no text beside it
engine: engine-at
wcag: [3.3.2]
tier: likely
---

# Field with no label and no text beside it

**Rule:** `at/field-no-label` · **WCAG:** 3.3.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A text field, text area, search box, number field, checkbox, radio button or switch that has no accessible name and no visible text where its label would sit. The name source is read from the browser's accessibility tree, so a field named by a `<label>`, `aria-label`, `aria-labelledby`, `title` or `placeholder` is never reported here. "Where its label would sit" is:

- For a text field: visible text ending up to 320 px before it on the same line (to its left, or to its right on a right-to-left page), or up to 48 px above it, including a floating label over its top edge.
- For a checkbox, radio button or switch: the same places, plus up to 320 px after it on the same line, where its label usually is.

Text inside buttons doesn't count. Disabled fields and fields that are hidden, smaller than 8 px or moved off screen (a native checkbox behind a custom one) are skipped. Menus (`<select>`) are reported by [`at/placeholder-only-label`](placeholder-only-label.md).

A single text field next to a button whose text names what the field takes ("Search", "Find a store", "Look up", "Apply code", "Track parcel") is labelled by that button for sighted users ([G167](https://www.w3.org/WAI/WCAG22/Techniques/general/G167)) and is not reported here; axe's `label` rule still reports its missing name (4.1.2). Buttons that name only the action ("Go", "Submit", "Send", "Subscribe", "Sign up") don't say what to enter, so they don't count. The button must sit just after the field (or over its end) or just below it, and the field must be the only text field in its form.

A field with visible text next to it that isn't its `<label>` is not reported either: the instruction is there for sighted users, and axe's `label` rule (4.1.2) and [`at/hint-not-associated`](hint-not-associated.md) cover the missing link.

## Who it affects

Everyone has to guess what to enter or what ticking the box means. Screen readers announce only "edit text" or "checkbox, not checked". People with cognitive disabilities and screen magnifier users, who see one field at a time, are hit hardest.

## Tier

A field with no label and no instruction fails [Understanding 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html), not only 4.1.2. Text further away, a picture, or the layout of a grid may still make the purpose clear, so the rule is `likely`, not `violation`.

## Evidence

`evidence.axTree` shows the field with no name. `evidence.data` has `textBeside` and the label `place` it looked in (`field` or `choice`).

## How to fix

Add a visible label:

```html
<label for="review">Your review</label>
<textarea id="review" name="review"></textarea>

<input id="public" type="checkbox" />
<label for="public">Show my name with the review</label>
```

For a single search field next to a "Search" button, give the field the same name:

```html
<input type="search" name="q" aria-label="Search" /> <button type="submit">Search</button>
```

## Examples

- Barrier: [`fixtures/site/at/field-no-label.html`](../../../fixtures/site/at/field-no-label.html) (a search field with a "Go" button, a text area and a checkbox with no label, and a field with unlinked text above it that this rule leaves to axe)
- Correct pattern: [`fixtures/site/at/field-no-label-ok.html`](../../../fixtures/site/at/field-no-label-ok.html) (including a search field with a "Search" button, G167)
