---
id: at/image-hidden-informative
title: Informative image hidden from screen readers
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Informative image hidden from screen readers

**Rule:** `at/image-hidden-informative` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

An image whose own markup says it means something, while the same markup hides it from screen readers:

- **Alt text, then hidden.** The image has real alt text (or an `aria-label`), but also `aria-hidden="true"` (on it or an ancestor) or `role="none"`/`role="presentation"`:

  ```html
  <img src="hours.png" alt="Open Monday to Friday, 9am to 5pm" aria-hidden="true" />
  <img src="award.png" alt="Winner, Best Small Shop 2026" role="presentation" />
  ```

- **Empty alt, words elsewhere.** The image has `alt=""` (or a presentational role and no alt), but a `title` or an `aria-describedby` description gives words for it:

  ```html
  <img src="map.png" alt="" title="Map: the shop is next to the station" />
  ```

The markup is valid, so rules scanners such as axe-core pass it. But the author wrote words for the image and then made sure screen readers don't get them.

The rule checks visible `img` and `role="img"` elements with an `aria-label`, at least 12 × 12 pixels, outside links, buttons and other controls. It leaves alone:

- a `role="none"` or `role="presentation"` the browser ignores (the image is focusable or has `aria-label`, `aria-describedby` or a similar attribute, so it stays exposed);
- text that says the image is decoration ("Decorative line", "ignore");
- text that is already next to the image (a logo hidden beside the company name, an icon hidden beside its word), because screen reader users already hear it.

At most 10 findings per page.

## Who it affects

- Screen reader users hear nothing for the image, so they miss opening hours, an award or a location that sighted users see.
- A `title` shows only as a tooltip when a mouse pointer rests on the image, so keyboard, touch and screen reader users don't get it either.

## Tier

`needs-review`. [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) lets decorative images be hidden, and code can't tell whether this image is decoration. The markup contradicts itself, so a person decides which half is right (ACT rule [e88epe](https://www.w3.org/WAI/standards-guidelines/act/rules/e88epe/), failed examples 2 and 3). It asks: "The author wrote … for this image and then hid it from screen readers. Does the image carry information people need?"

## Evidence

`evidence.data` has the `reason` (`hidden-with-alt`, `empty-alt-with-title` or `empty-alt-with-description`), how the image is hidden (`hiddenBy`: `aria-hidden`, `role` or `empty-alt`) and the words the author wrote (`text`).

## How to fix

If the image carries information, expose it: remove `aria-hidden="true"` and the presentational role, and put the words in the `alt` attribute, not only in `title` or a hidden description.

```html
<!-- Before -->
<img src="map.png" alt="" title="Map: the shop is next to the station" />
<!-- After -->
<img src="map.png" alt="Map: the shop is next to the station" />
```

If the image is decoration, make the markup agree: keep `alt=""` and remove the `title` and `aria-describedby`.

```html
<img src="divider.svg" alt="" />
```

## Examples

- Barrier: [`fixtures/site/at/image-hidden-informative.html`](../../../fixtures/site/at/image-hidden-informative.html)
- Correct pattern: [`fixtures/site/at/image-hidden-informative-ok.html`](../../../fixtures/site/at/image-hidden-informative-ok.html)
