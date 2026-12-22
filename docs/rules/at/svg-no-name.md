---
id: at/svg-no-name
title: Inline SVG with no text alternative
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Inline SVG with no text alternative

**Rule:** `at/svg-no-name` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

An inline `<svg>` picture (a logo, an illustration, a rating, a small chart) with no role, no accessible name and no text inside it, that nothing hides:

```html
<h2>Certified by</h2>
<svg width="160" height="64" viewBox="0 0 160 64">
  <rect width="160" height="64" rx="8" fill="#1d5c8c" />
  <path d="M24 32l12 12 24-24" stroke="#fff" stroke-width="6" fill="none" />
</svg>
```

axe-core's [`svg-img-alt`](../static/svg-img-alt.md) only checks SVGs that have `role="img"`, so it passes this one. A screen reader skips it or announces an unnamed graphic.

The rule looks at visible, top-level inline SVGs. It reports one when all of these are true:

1. It has no `role` attribute (`role="img"` is axe-core's to check; `role="none"` or `role="presentation"` hides it on purpose).
2. It has no name: no `aria-labelledby`, `aria-label` or `<title>` child with words.
3. It has no text of its own in `<text>` or `<foreignObject>`.
4. No graphic inside it has a role and a name of its own. A shape such as `<circle role="graphics-symbol" aria-label="1 circle">` is read by screen readers, so the picture's content is exposed even though the `<svg>` has no name ([ACT 7d6734](https://www.w3.org/WAI/standards-guidelines/act/rules/7d6734/proposed/), passed example 2). The roles counted are `img`, `graphics-symbol`, `graphics-object`, `graphics-document` and `figure`, named with `aria-labelledby`, `aria-label` or a `<title>` child; a graphic inside `aria-hidden="true"` doesn't count, and neither does one with a role but no name (failed example 3).
5. It is at least 24 pixels on its smaller side, so bullets and glyphs are left out.
6. It is not an icon of at most 48 pixels with text beside it ("[icon] Download"), which is taken as decoration of that text.

SVGs inside links, buttons and other controls (their name comes from the control), inside `role="img"`, or inside `aria-hidden="true"` or `inert` are not checked. At most 10 findings per page.

## Who it affects

Screen reader and braille display users miss what the picture shows or identifies: who certified the shop, how many stars a product has, which company the logo belongs to. Voice control users can't refer to it either.

## Tier

`needs-review`. Many inline SVGs are decoration, and [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) lets decoration go without a text alternative. Code can't tell a logo from an ornament (ACT rule [e88epe](https://www.w3.org/WAI/standards-guidelines/act/rules/e88epe/), failed example 4). It asks: "This … px SVG has no text alternative. Does it show information or identify something (a logo, a chart, a status), rather than being decoration?"

## Evidence

`evidence.data` has the rendered `width` and `height` in CSS pixels, and `evidence.html` the SVG's opening markup.

## How to fix

If the SVG carries information, give it `role="img"` and a name:

```html
<svg role="img" aria-label="Certified B Corporation" width="160" height="64" viewBox="0 0 160 64">
  …
</svg>
```

or with a `<title>`:

```html
<svg role="img" aria-labelledby="cert-title" width="160" height="64" viewBox="0 0 160 64">
  <title id="cert-title">Certified B Corporation</title>
  …
</svg>
```

If the shapes in it each carry part of the information (the symbols of a map key), naming each one also works:

```html
<svg width="168" height="48" viewBox="0 0 168 48">
  <circle
    role="graphics-symbol"
    aria-label="Easy trail: green circle"
    cx="24"
    cy="24"
    r="16"
    fill="#1d6b2f"
  />
  <rect
    role="graphics-symbol"
    aria-label="Moderate trail: blue square"
    x="68"
    y="8"
    width="32"
    height="32"
    fill="#1d5c8c"
  />
</svg>
```

If it is decoration, say so:

```html
<svg aria-hidden="true" width="160" height="64" viewBox="0 0 160 64">…</svg>
```

## Examples

- Barrier: [`fixtures/site/at/svg-no-name.html`](../../../fixtures/site/at/svg-no-name.html)
- Correct pattern: [`fixtures/site/at/svg-no-name-ok.html`](../../../fixtures/site/at/svg-no-name-ok.html) (a named logo, a hidden flourish, an icon beside its words, and a map key whose shapes are each a named `graphics-symbol`)
