---
axe: object-alt
title: Embedded object without a text alternative
wcag: [1.1.1]
---

# Embedded object without a text alternative

**Rule:** `static/object-alt` · **WCAG:** 1.1.1 · **Tier:** `violation` (axe is always sure for this rule) · **Engine:** `engine-static` (axe-core rule `object-alt`)

## What it catches

An `<object>` element that shows something (an SVG chart, an image, a PDF viewer) and has no name for screen readers. axe accepts a name from any of these:

- `aria-label`;
- `aria-labelledby`, pointing at visible text;
- `title`;
- `role="presentation"` or `role="none"`, which says the object is decoration and has nothing to say.

The fallback content between `<object>` and `</object>` doesn't count. Browsers show it only when the object fails to load, so while the object works, screen readers may never reach it.

The usual causes are charts and diagrams embedded as SVG files with `<object>` (often so that the SVG's own styles and scripts run), old Flash or PDF embeds, and markup copied from tutorials that rely on the fallback text as the description.

What axe leaves alone:

- an `<object>` without a `data` attribute, which loads nothing;
- an `<object>` that failed to load and shows its fallback content instead: then the fallback is what people get, and other rules check it;
- an `<object>` given a role that doesn't need a name, such as `role="document"`, when it can't take focus.

axe only checks that a name is there. Whether the name says what the object shows (a chart's trend and figures, not "chart") is for a person to judge. Clear A11Y's [`at/complex-image-no-long-description`](../at/complex-image-no-long-description.md) asks about charts and diagrams whose short name leaves their information out.

## Who it affects

People who are blind and use a screen reader, or who use speech or braille output. With no name, the object is skipped or announced as an unlabelled "embedded object", and they miss what it shows: for a chart, the very figures the page is about.

## How to fix

Give the object a name that says what it shows. `role="img"` tells screen readers to treat an embedded picture as one image, with the name as its description.

```html
<!-- Before: the fallback paragraph is shown only if the SVG fails to load -->
<object data="/charts/orders.svg" type="image/svg+xml">
  <p>Orders per quarter</p>
</object>

<!-- After -->
<object
  data="/charts/orders.svg"
  type="image/svg+xml"
  role="img"
  aria-label="Bar chart: orders rose every quarter, from 50 to 80, 120 and 160"
></object>
```

Also:

- **Name it from visible text** with `aria-labelledby` when a heading or caption next to it already describes it.
- **Decoration** that carries no information gets `role="presentation"`, not an empty label.
- **An image that doesn't need `<object>`** is simpler as `<img src="/charts/orders.svg" alt="…">`, which has `alt` built in.
- **A PDF or other document** embedded with `<object>` also needs a name, and a link to open or download it, since many browsers and screen readers can't read the embedded viewer.

**React:** the attributes are the same (`aria-label`, `role`), so JSX needs no change. **Vue:** the same.

## Correct pattern

A chart embedded as an SVG, named with `role="img"` and an `aria-label` that gives its figures, with a caption under it.

```html
<figure>
  <object
    data="/_assets/image-set/sales-chart.svg"
    type="image/svg+xml"
    role="img"
    aria-label="Bar chart: orders rose every quarter, from 50 to 80, 120 and 160"
    width="200"
    height="112"
  ></object>
  <figcaption>Orders per quarter in 2026</figcaption>
</figure>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/report --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/object-alt` no longer fires on that object.

## Examples

- Barrier: [`fixtures/site/static/object-no-alt.html`](../../../fixtures/site/static/object-no-alt.html) (an SVG chart embedded with `<object>` and no name)
- Correct pattern: [`fixtures/site/static/object-alt-ok.html`](../../../fixtures/site/static/object-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `object-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/object-alt)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [W3C ACT rule 8fc3b6: Object element rendering non-text content has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/8fc3b6/)
