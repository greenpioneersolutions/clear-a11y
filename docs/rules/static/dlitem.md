---
axe: dlitem
title: Term or definition outside a description list
wcag: [1.3.1]
---

# Term or definition outside a description list

**Rule:** `static/dlitem` · **WCAG:** 1.3.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `dlitem`)

## What it catches

A `<dt>` (a term) or `<dd>` (its description) that isn't inside a `<dl>` (a description list). Terms and descriptions only mean something as part of a list: the `<dl>` is what tells screen readers that these are pairs, and how many there are.

axe accepts a `<dt>` or `<dd>` whose parent is:

- a `<dl>`, or
- a `<div>` with no role (or `role="presentation"` or `role="none"`) that is itself directly inside a `<dl>`. HTML allows one `<div>` around each group of terms and descriptions, often for styling.

The `<dl>` must have no role, or `role="presentation"`, `role="none"` or `role="list"`. Another role, such as `role="table"`, takes the list away, and its items are reported.

The usual causes are a component that renders `<dt>` and `<dd>` pairs while the page around it is meant to supply the `<dl>` and doesn't, `<dd>` used only for its default indent, and wrappers nested more than one level deep (a `<div>` inside a `<div>` inside the `<dl>`).

A `<dt>` or `<dd>` with a `role` of its own isn't checked by this rule.

## Who it affects

Screen reader users. Inside a `<dl>`, screen readers announce a list with its number of items and read each term with its description, so people know what they are hearing and can skip the list. Outside one, the terms and descriptions read as loose lines of text, and the link between a term ("Weight") and its value ("1.2 kg") is lost.

## How to fix

Put the pairs inside a `<dl>`. If you need a wrapper for styling, use one `<div>` per group, directly inside the `<dl>`.

```html
<!-- Before: the component's terms and descriptions sit in a plain div -->
<div class="specs">
  <dt>Weight</dt>
  <dd>1.2 kg</dd>
</div>

<!-- After -->
<dl class="specs">
  <dt>Weight</dt>
  <dd>1.2 kg</dd>
</dl>
```

Also:

- **Only one wrapper level** is allowed between the `<dl>` and its `<dt>`/`<dd>`. Move styling hooks onto that one `<div>`, or onto the `<dt>` and `<dd>` themselves.
- **Not really pairs?** If the content isn't terms and their descriptions, use the element that fits it (a `<ul>`, a `<table>`, headings and paragraphs), and style it with CSS.

**React and Vue:** a component that renders `<dt>`/`<dd>` pairs should render its own `<dl>`, or be documented as one that must be placed inside one. A fragment (`<>…</>` or `<template>`) adds no element, so it is fine as the group around a pair.

## Correct pattern

Product details as a description list, with one `<div>` around each pair for styling.

```html
<dl class="specs">
  <div>
    <dt>Weight</dt>
    <dd>1.2 kg</dd>
  </div>
  <div>
    <dt>Fabric</dt>
    <dd>Recycled nylon</dd>
  </div>
</dl>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/product --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/dlitem` no longer fires on those terms and descriptions.

## Examples

- Barrier: [`fixtures/site/static/dt-dd-no-dl.html`](../../../fixtures/site/static/dt-dd-no-dl.html) (product details as terms and descriptions with no `<dl>` around them)
- Correct pattern: [`fixtures/site/static/dlitem-ok.html`](../../../fixtures/site/static/dlitem-ok.html) (the code above)

## Further reading

- [axe-core rule `dlitem` on Deque University](https://dequeuniversity.com/rules/axe/4.14/dlitem)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C technique H40: Using description lists](https://www.w3.org/WAI/WCAG22/Techniques/html/H40)
