---
axe: definition-list
title: Description list with other content inside
wcag: [1.3.1]
---

# Description list with other content inside

**Rule:** `static/definition-list` · **WCAG:** 1.3.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `definition-list`)

## What it catches

A `<dl>` (a description list) that holds something other than terms (`<dt>`) and their descriptions (`<dd>`). axe looks at the list's direct children, and looks through one `<div>` with no role, which HTML allows around each group of terms and descriptions. It reports the list when:

- an element other than `<dt>` or `<dd>` sits there, such as a `<p>`, a heading, a `<span>`, an `<li>` or a `<div>` with a role;
- text sits directly inside the `<dl>`, outside any `<dt>` or `<dd>`;
- the terms and descriptions are out of order: the list has terms but none is followed by a description, or descriptions with no term before them.

`<script>` and `<template>`, and elements hidden from screen readers, are skipped. A `<dl>` with a `role` attribute isn't checked. Common causes are a note or subheading added between the pairs, text typed straight into the list, and wrappers nested two levels deep. A `<dt>` or `<dd>` outside any `<dl>` is a different rule, [`dlitem`](dlitem.md).

## Who it affects

Screen reader users. A description list is announced as a list, with a count of its items, and each term is read with its description. Content that doesn't belong breaks that structure: depending on the browser and screen reader, the count is wrong, the stray content is read as part of a term, or the list isn't presented as one at all. People then lose the link between a term ("Weight") and its value ("2.1 kg").

## How to fix

Keep only terms, descriptions and one `<div>` per group inside the `<dl>`. Move anything else out, or into the `<dd>` it belongs to.

```html
<!-- Before: a note sits between the pairs -->
<dl>
  <dt>Weight</dt>
  <dd>2.1 kg</dd>
  <p class="note">The weight includes pegs and guy lines.</p>
  <dt>Pack size</dt>
  <dd>45 by 15 cm</dd>
</dl>

<!-- After: the note follows the list (or goes inside the description it explains) -->
<dl>
  <dt>Weight</dt>
  <dd>2.1 kg</dd>
  <dt>Pack size</dt>
  <dd>45 by 15 cm</dd>
</dl>
<p class="note">The weight includes pegs and guy lines.</p>
```

Also:

- **A heading for the list** goes before the `<dl>`, not inside it.
- **A wrapper for styling** must be a single `<div>` with no role around each group, directly inside the `<dl>`. Put styling hooks on it, or on the `<dt>` and `<dd>`, rather than adding another level.
- **Not really terms and descriptions?** Use the element that fits (a `<ul>`, a `<table>`, headings and paragraphs), and style it with CSS.

**React and Vue:** a component that renders inside a `<dl>` must render only `<dt>`, `<dd>` or one `<div>` per group. A fragment (`<>…</>` or `<template>`) adds no element, so it is fine as the group around a pair.

## Correct pattern

Product details as a description list, with one `<div>` around each pair and the note after the list.

```html
<dl class="specs">
  <div>
    <dt>Weight</dt>
    <dd>2.1 kg</dd>
  </div>
  <div>
    <dt>Pack size</dt>
    <dd>45 by 15 cm</dd>
  </div>
</dl>
<p>The weight includes pegs and guy lines.</p>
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

A finding counts as fixed when `static/definition-list` no longer fires on that list.

## Examples

- Barrier: [`fixtures/site/static/dl-invalid-children.html`](../../../fixtures/site/static/dl-invalid-children.html) (a note as a `<p>` between the term and description pairs)
- Correct pattern: [`fixtures/site/static/definition-list-ok.html`](../../../fixtures/site/static/definition-list-ok.html) (the code above)

## Further reading

- [axe-core rule `definition-list` on Deque University](https://dequeuniversity.com/rules/axe/4.14/definition-list)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C technique H40: Using description lists](https://www.w3.org/WAI/WCAG22/Techniques/html/H40)
