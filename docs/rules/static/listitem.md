---
axe: listitem
title: List item outside a list
wcag: [1.3.1]
---

# List item outside a list

**Rule:** `static/listitem` · **WCAG:** 1.3.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `listitem`)

## What it catches

An `<li>` whose parent isn't a list. An `<li>` must sit directly inside a `<ul>`, an `<ol>` or a `<menu>`, or inside an element with `role="list"`. axe also accepts a parent with `role="presentation"` or `role="none"`. Anything else around it, such as a `<div>`, a `<section>` or a `<ul>` whose role was changed to something else, is reported.

The usual causes are a component that renders `<li>` items but leaves the `<ul>` to whoever uses it, a wrapper `<div>` added between the list and its items (from a layout grid or an animation library), and a `<ul>` given a `role` such as `navigation` or `tablist`, which takes its list role away.

`<li>` elements hidden from screen readers aren't checked, and neither is an `<li>` with a `role` attribute of its own. The opposite mistake, a `<ul>` or `<ol>` with children that aren't list items, is axe's [`list`](list.md). An element with `role="listitem"` outside a list is [`aria-required-parent`](aria-required-parent.md).

## Who it affects

Screen reader users. Inside a real list, a screen reader announces "list, 3 items", says "1 of 3" as the user moves through, and lets them jump past the list. Items with no list around them may be read as loose lines, with no count and no way to tell where the group starts or ends. Some screen readers announce them in confusing ways, or not as items at all.

## How to fix

Put the `<li>` elements directly inside a `<ul>` or `<ol>`. Use `<ol>` when the order matters, such as steps.

```html
<!-- Before: the steps have no list around them -->
<div class="steps">
  <li>Pack the item in its box.</li>
  <li>Print the returns label.</li>
</div>

<!-- After -->
<ol class="steps">
  <li>Pack the item in its box.</li>
  <li>Print the returns label.</li>
</ol>
```

Also:

- **A wrapper you need for styling goes inside the `<li>`**, or style the `<ul>` itself (it can be a flex or grid container).
- **Don't give a `<ul>` another role.** Put the role on an element around the list instead, such as `<nav><ul>…</ul></nav>`.
- **A component that renders items** should render the list too, or its documentation should say it must be placed inside one.

**React:** when a component returns `<li>` elements, the `<ul>` or `<ol>` must be its direct parent in the rendered HTML. A Fragment adds no element, so it's safe; a wrapper `<div>` is not. **Vue:** the same, with `v-for` on the `<li>`.

## Correct pattern

Returns steps as a numbered list.

```html
<h2>How to return an item</h2>
<ol class="steps">
  <li>Pack the item in its original box.</li>
  <li>Print the returns label from your order page.</li>
  <li>Drop the parcel at any post office.</li>
</ol>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/returns --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/listitem` no longer fires on those list items.

## Examples

- Barrier: [`fixtures/site/static/li-no-list.html`](../../../fixtures/site/static/li-no-list.html) (returns steps as `<li>` elements in a plain `<div>`)
- Correct pattern: [`fixtures/site/static/listitem-ok.html`](../../../fixtures/site/static/listitem-ok.html) (the code above)

## Further reading

- [axe-core rule `listitem` on Deque University](https://dequeuniversity.com/rules/axe/4.14/listitem)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [HTML standard: the `li` element](https://html.spec.whatwg.org/multipage/grouping-content.html#the-li-element)
