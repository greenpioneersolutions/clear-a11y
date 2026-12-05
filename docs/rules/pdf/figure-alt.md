---
id: pdf/figure-alt
title: PDF figure without alternative text
engine: engine-pdf
wcag: [1.1.1]
tier: violation
---

# PDF figure without alternative text

**Rule:** `pdf/figure-alt` · **WCAG:** 1.1.1 · **Tier:** `violation` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A `Figure` tag in the PDF has neither an `Alt` entry nor `ActualText`. Tagging content as a Figure tells assistive technology it carries meaning, so it needs a text alternative (W3C technique [PDF1](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF1)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.3-1.

**Where:** The whole document: veraPDF reports structure-tree problems without a page. The evidence keeps the Figure's object number.

## Who it affects

Screen reader users hear "graphic" or nothing where the chart, photo or diagram is, and miss what it shows. Braille display users get the same gap.

## Tier

`violation`: a Figure tag is content the author declared meaningful, so a missing alternative fails [1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) with no judgment involved, like axe-core's `image-alt` on a web page. Whether existing alt text is _good_ is not checked: that needs a person.

## How to fix

Give every tagged figure alternative text that says what the image shows or does. In Acrobat: **Accessibility > Set Alternate Text**; in Word, set the picture's alt text before exporting a tagged PDF. Decorative images should be marked as artifacts instead, so they are skipped.

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
