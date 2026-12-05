---
id: pdf/language
title: PDF language is not set
engine: engine-pdf
wcag: [3.1.1]
tier: likely
---

# PDF language is not set

**Rule:** `pdf/language` · **WCAG:** 3.1.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

The PDF doesn't say what language its text is in: no `/Lang` in the catalog (or the tags), an invalid language tag, or metadata without a language (W3C technique [PDF16](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF16)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.2-29, 7.2-33, 7.2-34.

**Where:** Each PDF page with text whose language can't be determined.

## Who it affects

Screen readers pick a voice and pronunciation rules from the language. Without it, a French document may be read with English pronunciation and be hard to understand.

## Tier

`likely`: veraPDF reports each piece of text whose language can't be determined. When the document language is missing that fails [3.1.1](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html); when only a passage lacks it, the issue may be 3.1.2 instead.

## How to fix

Set the document language (Acrobat: **File > Properties > Advanced > Reading Options > Language**; Word sets it from the document's proofing language when exporting).

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
