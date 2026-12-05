---
id: pdf/heading-structure
title: PDF headings are inconsistent
engine: engine-pdf
wcag: [1.3.1]
tier: likely
---

# PDF headings are inconsistent

**Rule:** `pdf/heading-structure` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

Numbered headings skip levels in a document that relies on them, or the document mixes numbered headings (`H1`-`H6`) with unnumbered `H` tags, or one section holds several `H` tags (W3C technique [PDF9](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF9)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.4.2-1, 7.4.4-1, 7.4.4-2, 7.4.4-3.

## Who it affects

Screen reader users navigating by heading get a misleading outline of the document.

## Tier

`likely`: exact checks of the tags; whether the headings match the visual headings needs a person.

## How to fix

Use `H1`-`H6` in order without skipping levels, or `H` tags nested in sections, not both.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
