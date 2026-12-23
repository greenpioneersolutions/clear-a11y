---
axe: list
title: List with children that aren't list items
wcag: [1.3.1]
---

# List with children that aren't list items

**Rule:** `static/list` · **WCAG:** 1.3.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `list`)

## What it catches

A `<ul>` or `<ol>` with a direct child that isn't an `<li>`. Only `<li>`, `<script>` and `<template>` elements may sit directly inside a list. A `<div>`, a `<p>`, a heading or loose text between the items breaks the list, and screen readers may not announce it as a list or may count its items wrong.

The usual causes are a wrapper `<div>` around each item (from a layout grid, an animation library or a card component), a heading or a divider placed inside the list, text typed straight into the `<ul>`, and a list item component that renders a `<div>` instead of an `<li>`.

Children hidden from screen readers (`display: none`, the `hidden` attribute or `aria-hidden="true"`) are ignored. A direct child with `role="listitem"` is accepted, an `<li>` whose `role` was changed to something else is reported, and a `<ul>` or `<ol>` with a `role` attribute of its own isn't checked by this rule.

The opposite mistake, an `<li>` with no `<ul>` or `<ol>` around it, is axe's [`listitem`](listitem.md) rule. axe can't see lists that aren't marked up as lists at all, such as lines that start with "•" or "1." in a paragraph; a person needs to spot those.

## Who it affects

Screen reader users. For a real list, a screen reader announces "list, 3 items", lets the user jump past it or from item to item, and says when the list ends. A broken list may lose all of that: the user doesn't know how long it is, where it ends, or which lines belong together.

## How to fix

Make every direct child of the `<ul>` or `<ol>` an `<li>`. Move anything else inside an `<li>`, or out of the list.

```html
<!-- Before -->
<ul>
  <div>Unlimited projects</div>
  <div>Priority support</div>
</ul>

<!-- After -->
<ul>
  <li>Unlimited projects</li>
  <li>Priority support</li>
</ul>
```

Also:

- **A heading for the list goes before the list,** not inside it.
- **A wrapper you need for styling goes inside the `<li>`** (`<li><div class="card">…</div></li>`), or style the `<li>` itself.
- **An item can hold more than one element:** paragraphs, images or a nested list all go inside its `<li>`.

**React:** each item must be an `<li>` with nothing around it. If a component renders the item, make the `<li>` the outermost element it returns, and put the `key` on what `map` returns (the `<li>`, or the item component). A Fragment adds no element, so it's safe (write `<Fragment key={…}>` when it needs a key); a wrapper `<div>` is not.

```jsx
// Before: each item is wrapped in a div
<ul>
  {features.map((f) => (
    <div key={f.id}>
      <li>{f.name}</li>
    </div>
  ))}
</ul>

// After
<ul>
  {features.map((f) => (
    <li key={f.id}>{f.name}</li>
  ))}
</ul>
```

**Vue:** put `v-for` on the `<li>` itself. A `<template v-for>` renders no element of its own, so you can also use it to repeat more than one `<li>` per item.

```vue
<ul>
  <li v-for="f in features" :key="f.id">{{ f.name }}</li>
</ul>
```

## Correct pattern

A bulleted list and a numbered list, one of whose items holds two paragraphs.

```html
<h2>Pro plan features</h2>
<ul>
  <li>Unlimited projects</li>
  <li>Priority support</li>
  <li>Daily backups</li>
</ul>
<h2>How to upgrade</h2>
<ol>
  <li>Open <strong>Settings</strong>.</li>
  <li>Choose <strong>Plan</strong>.</li>
  <li>
    <p>Select <strong>Pro</strong> and confirm.</p>
    <p>You pay the new price from your next billing date.</p>
  </li>
</ol>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/pricing --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/list` no longer fires on that list.

## Examples

- Barrier: [`fixtures/site/static/list-invalid-children.html`](../../../fixtures/site/static/list-invalid-children.html) (a feature list whose items are `<div>` elements)
- Correct pattern: [`fixtures/site/static/list-ok.html`](../../../fixtures/site/static/list-ok.html) (the code above)

## Further reading

- [axe-core rule `list` on Deque University](https://dequeuniversity.com/rules/axe/4.14/list)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
