---
id: pdf/tab-order
title: PDF tab order may not follow the structure
engine: engine-pdf
wcag: [2.4.3]
tier: likely
---

# PDF tab order may not follow the structure

**Rule:** `pdf/tab-order` · **WCAG:** 2.4.3 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A page with links or form fields doesn't set `/Tabs /S`, so the Tab key doesn't follow the document structure (W3C technique [PDF3](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF3)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.18.3-1.

**Where:** The PDF page without a tab order.

## Who it affects

Keyboard users may tab through links and fields in an order that doesn't match the reading order.

## Tier

`likely`: the default (row) order may already match the reading order on simple pages, so this isn't always a [2.4.3](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) failure.

## How to fix

Set every page's tab order to follow the document structure (Acrobat: **Page Thumbnails > Page Properties > Tab Order > Use Document Structure**).

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
