---
axe: select-name
title: Dropdown without a label
wcag: [4.1.2]
---

# Dropdown without a label

**Rule:** `static/select-name` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `select-name`)

## What it catches

A `<select>` with no accessible name (the text a screen reader announces for it), so people who can't see the screen don't know what the choice is about. A dropdown passes when a `<label>` is connected to it (the label wraps it, or its `for` matches the dropdown's `id`), or when it has an `aria-label`, an `aria-labelledby` or a `title`.

The usual causes:

- text next to the dropdown that isn't connected to it, such as "Sort by" in a `<span>`;
- sort and filter bars where the design shows only the dropdowns, with no words around them;
- a first option that acts as the label ("Choose a country"). The selected option is the dropdown's value, not its name, and it changes as soon as someone picks something else;
- a label hidden with `display: none`, which hides it from screen readers too (axe reports that case on its own).

This rule checks the native `<select>` element only. A custom dropdown built from `<div>`s with `role="combobox"` or `role="listbox"` is checked by axe's `aria-input-field-name` rule, and its keyboard behavior by Clear A11Y's [`widgets/combobox-keyboard`](../widgets/combobox-keyboard.md) and [`widgets/listbox-keyboard`](../widgets/listbox-keyboard.md). axe doesn't judge whether the label says enough; the opt-in AI judge [`ai/descriptive-headings-labels`](../ai/descriptive-headings-labels.md) does.

## Who it affects

Screen reader users hear "combo box, Most popular" and have to guess what "Most popular" belongs to. Voice control users can't say "click Sort by" to open a dropdown that has no name. A connected label also helps mouse and touch users: clicking it moves focus to the dropdown.

## How to fix

Give each dropdown a visible `<label>` and connect it with `for` and `id`, or wrap the dropdown in the label. Keep the options for values only.

```html
<!-- Before: the text is not connected to the dropdown -->
<span>Sort by</span>
<select id="sort" name="sort">
  <option value="popular">Most popular</option>
  <option value="price-asc">Price, low to high</option>
</select>

<!-- After -->
<label for="sort">Sort by</label>
<select id="sort" name="sort">
  <option value="popular">Most popular</option>
  <option value="price-asc">Price, low to high</option>
</select>
```

If the layout has no room for visible text, hide the label only visually, with a "visually hidden" CSS class, or use `aria-label="Sort by"`. Don't use `display: none` or `hidden` on the label. A `title` passes axe, but it shows only as a tooltip on mouse hover, so a real label is better.

**React:** `for` is written `htmlFor`, and the selected option is set with `value` or `defaultValue` on the `<select>` rather than `selected` on an `<option>`:

```jsx
<label htmlFor="sort">Sort by</label>
<select id="sort" name="sort" defaultValue="popular">
  <option value="popular">Most popular</option>
  <option value="price-asc">Price, low to high</option>
</select>
```

**Vue:** `for` works as in HTML, and `v-model` on the `<select>` doesn't change how the label connects.

## Correct pattern

A filter form: each dropdown has its own `<label>` connected by `for`, and the first option of the size filter is a real choice ("Any size"), not a stand-in for the label.

```html
<form action="/results" method="get">
  <p>
    <label for="sort">Sort by</label>
    <select id="sort" name="sort">
      <option value="popular">Most popular</option>
      <option value="price-asc">Price, low to high</option>
      <option value="price-desc">Price, high to low</option>
    </select>
  </p>
  <p>
    <label for="size">Shoe size (EU)</label>
    <select id="size" name="size">
      <option value="">Any size</option>
      <option value="40">40</option>
      <option value="41">41</option>
      <option value="42">42</option>
    </select>
  </p>
  <p><button type="submit">Show results</button></p>
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/results --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/select-name` no longer fires on that dropdown. Then turn on a screen reader and move to the dropdown: you should hear its label before its value.

## Examples

- Barrier: [`fixtures/site/static/select-no-label.html`](../../../fixtures/site/static/select-no-label.html) (a sort order dropdown with unconnected text next to it)
- Correct pattern: [`fixtures/site/static/select-name-ok.html`](../../../fixtures/site/static/select-name-ok.html) (the code above)

## Further reading

- [axe-core rule `select-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/select-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Labeling controls](https://www.w3.org/WAI/tutorials/forms/labels/) (W3C forms tutorial)
- Related pages: [`label`](label.md) (text fields and text areas without a label)
