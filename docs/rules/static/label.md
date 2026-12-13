---
axe: label
title: Form field without a label
wcag: [4.1.2]
---

# Form field without a label

**Rule:** `static/label` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `label`)

## What it catches

An `<input>` or `<textarea>` with no accessible name (the text a screen reader announces for it), so screen readers and other assistive technology can't say what the field is for. A field passes when a `<label>` is connected to it (the label wraps the field, or its `for` matches the field's `id`), or when it has an `aria-label`, an `aria-labelledby`, a `title` or a `placeholder`. Buttons, hidden inputs and image inputs are not checked by this rule, and `<select>` has a rule of its own, `select-name`.

The usual causes:

- text next to the field that isn't connected to it, such as a `<span>` or a `<p>` where a `<label>` should be;
- a `for` that doesn't match the field's `id`, often after a component was copied or rendered twice with the same id;
- search boxes and filters designed with only an icon;
- a label hidden with `display: none`, which hides it from screen readers as well (axe reports that case too).

axe accepts a `placeholder` as a name, but a placeholder is not a label: it disappears as soon as you type and is often hard to read. Clear A11Y's [`at/placeholder-only-label`](../at/placeholder-only-label.md) reports fields whose only label is the placeholder. axe also doesn't judge whether the label says enough; the opt-in AI judge [`ai/descriptive-headings-labels`](../ai/descriptive-headings-labels.md) does.

## Who it affects

Screen reader users reach the field and hear only its type, such as "edit text" or "spin button", with no idea what to enter. Voice control users can't say "click Email" to move to a field that has no name. A connected label also helps everyone who uses a mouse or a touch screen: clicking the label puts the cursor in the field, or ticks the checkbox, which makes small controls much easier to hit.

## How to fix

Give each field a visible `<label>` and connect it, either by wrapping the field in the label or by setting the label's `for` to the field's `id`. Use `aria-label` only when there is truly no room for visible text.

```html
<!-- Before: the text is not connected to the field -->
<span>Quantity</span>
<input id="quantity" type="number" min="1" value="1" />

<!-- After -->
<label for="quantity">Quantity</label>
<input id="quantity" type="number" min="1" value="1" />
```

Check these too:

- **`for` must match the `id` exactly, and ids must be unique.** If a component with a fixed id appears twice on a page, the second label points at the first field.
- **Hide a label only visually**, with a "visually hidden" CSS class, never with `display: none` or `hidden`. A visible label is better still.
- **Radio buttons and checkboxes:** each one gets its own label, and the question for the group goes in a `<legend>` inside a `<fieldset>`.

**React:** `for` is written `htmlFor` in JSX. In a reusable field component, create the id with `useId()` so each copy of the component gets its own:

```jsx
import { useId } from 'react';

function QuantityField() {
  const id = useId();
  return (
    <>
      <label htmlFor={id}>Quantity</label>
      <input id={id} type="number" min="1" defaultValue="1" />
    </>
  );
}
```

**Vue:** `for` works as in HTML. Vue 3.5 and later have a `useId()` for the same purpose:

```vue
<script setup>
import { useId } from 'vue';
const id = useId();
</script>

<template>
  <label :for="id">Quantity</label>
  <input :id="id" type="number" min="1" value="1" />
</template>
```

## Correct pattern

A delivery form: fields with labels connected by `for`, a group of radio buttons in a `<fieldset>` with a `<legend>`, and a checkbox wrapped in its label.

```html
<form action="/checkout" method="post">
  <label for="full-name">Full name</label>
  <input id="full-name" name="name" type="text" autocomplete="name" />

  <label for="delivery-note">Delivery instructions (optional)</label>
  <textarea id="delivery-note" name="note" rows="3"></textarea>

  <fieldset>
    <legend>Delivery speed</legend>
    <input id="speed-standard" type="radio" name="speed" value="standard" checked />
    <label for="speed-standard">Standard, 3 to 5 days</label>
    <input id="speed-express" type="radio" name="speed" value="express" />
    <label for="speed-express">Express, next day</label>
  </fieldset>

  <label><input type="checkbox" name="updates" /> Email me about my order</label>

  <button type="submit">Continue</button>
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/checkout --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/label` no longer fires on that field. If you fixed it with a placeholder, the accessibility-tree layer (`--engines static,at`) will still report [`at/placeholder-only-label`](../at/placeholder-only-label.md): add a real label.

## Examples

- Barrier: [`fixtures/site/static/input-no-label.html`](../../../fixtures/site/static/input-no-label.html) (a quantity field with unconnected text next to it)
- Correct pattern: [`fixtures/site/static/label-ok.html`](../../../fixtures/site/static/label-ok.html) (the code above)

## Further reading

- [axe-core rule `label` on Deque University](https://dequeuniversity.com/rules/axe/4.14/label)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Labeling controls](https://www.w3.org/WAI/tutorials/forms/labels/) (W3C forms tutorial)
- Related Clear A11Y rules: [`at/placeholder-only-label`](../at/placeholder-only-label.md) (the placeholder is the only label) and [`at/label-in-name`](../at/label-in-name.md) (the visible label isn't part of the accessible name)
