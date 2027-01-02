---
axe: image-alt
title: Image without a text alternative
wcag: [1.1.1]
---

# Image without a text alternative

**Rule:** `static/image-alt` · **WCAG:** 1.1.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `image-alt`)

## What it catches

An `<img>` element that gives screen readers and other assistive technology no text to use in place of the picture. An image passes when it has an `alt` attribute, an `aria-label`, an `aria-labelledby` that points at text, a `title`, or `role="presentation"` (or `role="none"`). An empty `alt=""` passes too: it marks the image as decorative. An `alt` that holds only a space fails.

The usual causes are images added through a CMS or a component that has no field for alt text, product photos and logos that never got one, and the belief that `alt` is optional. Images hidden from screen readers (`display: none`, the `hidden` attribute or `aria-hidden="true"`) are skipped.

axe can tell whether an image has a text alternative, but not whether the text is any good: `alt="IMG_2041.jpg"` or `alt="photo"` passes. Clear A11Y's [`at/alt-text-suspicious`](../at/alt-text-suspicious.md) reports file names, URLs and placeholder words, and the opt-in AI judge [`ai/alt-text`](../ai/alt-text.md) asks whether the text matches the picture. Other kinds of images have their own axe rules: [`input-image-alt`](input-image-alt.md) for `<input type="image">`, `role-img-alt` for elements with `role="img"`, and `svg-img-alt` for `<svg role="img">`.

## Who it affects

People who can't see the image. Screen reader users hear nothing, or hear the file name spelled out, because some screen readers fall back to the image address when there is no alt. Braille display users get the same gap. People whose images don't load (a slow connection, a data saver, a broken link) see the alt text in place of the picture, so with no alt they see nothing. Search engines index alt text too.

## How to fix

Give every `<img>` an `alt` attribute. When the image carries information, write what it tells a sighted person in a short phrase. When it is decoration, or repeats text that is already next to it, use an empty `alt=""` so screen readers skip it.

```html
<!-- Before: no alt, so a screen reader may read out the file name -->
<img src="/products/jacket-front.jpg" />

<!-- After -->
<img src="/products/jacket-front.jpg" alt="Green rain jacket with a hood, front view" />
```

Choosing the text:

- **Say what matters here**, not every detail. A product photo needs the product and what sets it apart. The same photo used as a background flourish on a banner needs `alt=""`.
- **Leave out "image of" or "picture of".** Screen readers already say it's an image.
- **An image of text** gets that text, word for word, as its alt.
- **An image that is the only content of a link** gets alt text that says where the link goes, not what the picture shows: `alt="Trail Shop home"` for a logo that links to the home page.
- **Charts and diagrams** get a short alt with the main point, and the full data in nearby text or a table.
- **Empty is not the same as missing.** `alt=""` says "skip this". No `alt` at all says nothing, and screen readers guess.
- **A CAPTCHA image** gets alt text that says what it is for, never its characters: `alt="CAPTCHA security check: type the characters in this image. An audio version is below."` Put an audio version or another way past it next to the image. See [CAPTCHA and sign-in](../at/captcha.md).

**React:** the attribute is `alt`, as in HTML. In your own image component, make `alt` a required prop, and pass `alt=""` on purpose for decoration. Next.js's `<Image>` already requires it. **Vue:** nothing differs; use `:alt` when the text comes from data.

In both, an `alt` bound to `undefined` or `null` is dropped from the page, and the rule fires. Make sure the data has text, and use `''` only for images that really are decorative.

## Correct pattern

A product card with an informative photo and a decorative icon next to text that says the same thing, and a chart whose alt gives its main point.

```html
<article>
  <img
    src="/_assets/image-set/jacket-front.svg"
    alt="Green rain jacket with a hood, front view"
    width="240"
    height="240"
  />
  <h2>Hooded rain jacket</h2>
  <p>
    <img src="/_assets/image-set/icon-truck.svg" alt="" width="24" height="24" />
    Free delivery
  </p>
</article>
<figure>
  <img
    src="/_assets/image-set/sales-chart.svg"
    alt="Bar chart: orders rose every quarter, from 50 to 80, 120 and 160"
    width="200"
    height="112"
  />
  <figcaption>Orders per quarter in 2026</figcaption>
</figure>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/products/rain-jacket --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/image-alt` no longer fires on that image. Then read the alt text you wrote out loud next to the image: does it give a listener what the picture gives a viewer?

## Examples

- Barrier: [`fixtures/site/static/img-missing-alt.html`](../../../fixtures/site/static/img-missing-alt.html) (a product photo with no alt)
- Correct pattern: [`fixtures/site/static/image-alt-ok.html`](../../../fixtures/site/static/image-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `image-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/image-alt)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [An alt decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/) (W3C images tutorial)
- Related Clear A11Y rules: [`at/alt-text-suspicious`](../at/alt-text-suspicious.md) (alt text that is a file name or placeholder), [`ai/alt-text`](../ai/alt-text.md) (alt text that doesn't match the image) and [`input-image-alt`](input-image-alt.md) (image buttons)
