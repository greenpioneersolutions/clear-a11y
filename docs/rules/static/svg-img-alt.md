---
axe: svg-img-alt
title: SVG image without a text alternative
wcag: [1.1.1]
---

# SVG image without a text alternative

**Rule:** `static/svg-img-alt` · **WCAG:** 1.1.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `svg-img-alt`)

## What it catches

An inline `<svg>` that says it is a picture, with `role="img"`, and has no name for screen readers. The rule also checks shapes inside an SVG that have `role="graphics-symbol"` or `role="img"`, and an `<svg role="graphics-document">`. axe accepts a name from any of these:

- a `<title>` element as the first level of children, with words in it;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual causes are icon and logo components that add `role="img"` to every SVG (often because a linter asked for a role) but leave the name out, and SVGs exported from a design tool whose `<title>` was deleted or left empty.

What axe leaves alone:

- an SVG without one of those roles. Clear A11Y's [`at/svg-no-name`](../at/svg-no-name.md) asks about large inline SVGs with no role and no name;
- an SVG hidden from screen readers with `aria-hidden="true"`, or not shown at all;
- an SVG inside a link or button with no role of its own: the link or button needs the name ([`link-name`](link-name.md), [`button-name`](button-name.md)).

axe only checks that a name is there. Whether the name says what the picture shows (the certification, the rating, the chart's figures) is for a person to judge.

## Who it affects

People who are blind and use a screen reader, or who use speech or braille output. `role="img"` tells the screen reader there is a picture here, so with no name it announces an unlabelled "image" or skips it, and they miss what it shows: a logo that tells them whose site this is, a badge, a rating.

## How to fix

Give the SVG a name that says what it shows. A `<title>` as the first child works, and so does `aria-label`.

```html
<!-- Before: role="img" and no name -->
<svg role="img" width="160" height="64" viewBox="0 0 160 64">
  <rect width="160" height="64" rx="8" fill="#1d5c8c" />
  <path d="M24 32l12 12 24-24" stroke="#fff" stroke-width="6" fill="none" />
</svg>

<!-- After -->
<svg role="img" width="160" height="64" viewBox="0 0 160 64">
  <title>Green Shop Standard: certified</title>
  <rect width="160" height="64" rx="8" fill="#1d5c8c" />
  <path d="M24 32l12 12 24-24" stroke="#fff" stroke-width="6" fill="none" />
</svg>
```

Also:

- **Decoration** that carries no information gets `aria-hidden="true"` instead of `role="img"`, so screen readers skip it.
- **Name it from visible text** with `aria-labelledby` when a caption next to it already says what it shows.
- **An SVG file** shown with `<img src="badge.svg" alt="…">` gets its name from `alt`, and this rule doesn't apply.
- **Icon components** that take a `title` or `label` prop should set the name from it, and set `aria-hidden="true"` when no label is given.

**React:** JSX writes the attributes the same way (`role="img"`, `aria-label`), and `<title>` works as a child. **Vue:** the same.

## Correct pattern

A certification badge drawn as an inline SVG, named with a `<title>`.

```html
<p>Our shop is certified by</p>
<svg role="img" width="160" height="64" viewBox="0 0 160 64">
  <title>Green Shop Standard: certified</title>
  <rect width="160" height="64" rx="8" fill="#1d5c8c" />
  <path d="M24 32l12 12 24-24" stroke="#fff" stroke-width="6" fill="none" />
</svg>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/about --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/svg-img-alt` no longer fires on that SVG.

## Examples

- Barrier: [`fixtures/site/static/svg-role-img-no-name.html`](../../../fixtures/site/static/svg-role-img-no-name.html) (a certification badge with `role="img"` and no name)
- Correct pattern: [`fixtures/site/static/svg-img-alt-ok.html`](../../../fixtures/site/static/svg-img-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `svg-img-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/svg-img-alt)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [W3C ACT rule 7d6734: SVG element with explicit role has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/7d6734/)
