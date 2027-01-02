---
id: ocr/image-text-not-in-alt
title: Image text missing from its alt text
engine: engine-ocr
wcag: [1.1.1]
tier: likely
---

# Image text missing from its alt text

**Rule:** `ocr/image-text-not-in-alt` · **WCAG:** 1.1.1 · **Tier:** `likely` · **Engine:** `engine-ocr` (opt-in, needs `@clear-a11y/engine-ocr`)

## What it catches

An image that shows words its text alternative doesn't say. OCR (optical character recognition) reads the words in the rendered image, and the check compares them with the image's alt text (or `aria-label`, or `aria-labelledby`):

```html
<!-- The banner reads "Winter coats half price this week". -->
<img src="coats-offer.png" alt="Offer" />
```

It fires when OCR reads at least three words of three or more letters, each at 80% confidence or more, and more than half of those words are missing from the alt text. It checks `<img>`, `<input type="image">`, `<canvas>` and inline SVG pictures that have a text alternative.

An image marked as decoration (`alt=""`, `role="presentation"` or `aria-hidden="true"`) that shows such words is a `needs-review` question instead: decoration is fine when the same words are on the page as text, and wrong when they aren't.

Left out, like the [images of text check](../at/image-of-text.md): logos and brand marks, charts, maps, diagrams, photos and screenshots, the first image in the header, images linked to the home page, images too small for readable words, and images in a `<figure>` whose caption says the words. An image with no text alternative at all is left to `static/image-alt`, which reports it already.

Only scans with OCR turned on (`engines.ocr`) run this check. See [OCR checks](../../ocr.md).

## Who it affects

Screen reader users hear the alt text instead of seeing the picture, so they miss the offer, the instruction or the warning it shows. So does anyone whose browser doesn't load images, and people using voice control or translation tools that work from the page's text.

## Tier

`likely`: OCR is confident about the words, but it can misread, and a person may decide a short alt text covers a picture whose words are only decoration. An image marked as decoration is `needs-review`, because whether its words are also on the page as text is a call OCR can't make. It is never a `violation`.

## How to fix

Put the words the image shows in its alt text:

```html
<img src="coats-offer.png" alt="Winter coats half price this week" />
```

Better still, use real text styled with CSS, which people can also resize, recolour and translate (this also fixes [images of text](../at/image-of-text.md), 1.4.5):

```html
<p class="offer">Winter coats half price this week</p>
```

If the image is decoration and its words are already on the page as text, keep `alt=""`.

## Examples

- Barrier: [`fixtures/site/ocr/image-text-not-in-alt.html`](../../../fixtures/site/ocr/image-text-not-in-alt.html)
- Correct pattern: [`fixtures/site/ocr/ok.html`](../../../fixtures/site/ocr/ok.html)

The benchmark scores this rule in its OCR section, from [`fixtures/expected-ocr/`](../../../fixtures/expected-ocr/ocr/image-text-not-in-alt.json).
