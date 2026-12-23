---
axe: role-img-alt
title: Element with role="img" without a text alternative
wcag: [1.1.1]
---

# Element with role="img" without a text alternative

**Rule:** `static/role-img-alt` · **WCAG:** 1.1.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `role-img-alt`)

## What it catches

An HTML element given `role="img"` that has no name. `role="img"` tells screen readers to treat the element, and everything inside it, as one picture. Its content isn't read, so the picture needs a name of its own. axe accepts a name from any of these:

- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

Text inside the element doesn't count: a `role="img"` element doesn't take its name from its content.

The usual causes are icons and pictures drawn with CSS (a background image, a sprite, an icon font) on a `<span>` or `<div>` that was given `role="img"` but no label, star ratings and charts built from small elements, and emoji wrapped in a `<span role="img">` without an `aria-label`.

Only HTML elements are checked here. An `<img>` is [`image-alt`](image-alt.md), an inline `<svg role="img">` is [`svg-img-alt`](svg-img-alt.md), and an `<object>` is [`object-alt`](object-alt.md). Elements hidden from screen readers aren't checked. axe only checks that a name is there; whether the name describes the picture is for a person to judge. Clear A11Y's [`at/background-image-content`](../at/background-image-content.md) asks a person about CSS background images that may carry information.

## Who it affects

Screen reader users hear "image" or "graphic" and nothing else, so they miss what the picture shows: the weather, a rating, a status. Braille display users get the same empty role. Voice control users can't refer to it by name.

## How to fix

Give the element a name that says what the picture tells sighted users, with `aria-label`, or with `aria-labelledby` pointing at visible text.

```html
<!-- Before: a weather icon drawn with CSS, with no name -->
<span class="weather-icon sunny" role="img"></span>

<!-- After -->
<span class="weather-icon sunny" role="img" aria-label="Sunny"></span>
```

Also:

- **If the picture is only decoration,** remove `role="img"` and hide it with `aria-hidden="true"` instead of naming it.
- **If text next to the picture already says the same thing,** the picture is decoration too: hide it rather than repeat the words.
- **An emoji or a symbol wrapped in a span** needs an `aria-label` that says what it means here, such as `<span role="img" aria-label="Vegetarian">🌱</span>`.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes `role` and `aria-label` the same way. Icon components that take a `label` prop should set `aria-label` from it, and `aria-hidden="true"` when there's no label. **Vue:** the same as HTML.

## Correct pattern

A weather icon drawn with CSS, named with `aria-label`.

```html
<p class="forecast">
  <span id="forecast-icon" class="weather-icon" role="img" aria-label="Sunny"></span>
  Tomorrow: 18°C
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/weather --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/role-img-alt` no longer fires on that element.

## Examples

- Barrier: [`fixtures/site/static/role-img-no-name.html`](../../../fixtures/site/static/role-img-no-name.html) (a weather icon drawn with CSS, with `role="img"` and no name)
- Correct pattern: [`fixtures/site/static/role-img-alt-ok.html`](../../../fixtures/site/static/role-img-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `role-img-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/role-img-alt)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [W3C ACT rule 23a2a8: Image has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/23a2a8/)
