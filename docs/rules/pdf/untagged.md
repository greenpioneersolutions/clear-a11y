---
id: pdf/untagged
title: PDF content is not tagged
engine: engine-pdf
wcag: [1.3.1]
tier: likely
---

# PDF content is not tagged

**Rule:** `pdf/untagged` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

The PDF is not marked as tagged, has no structure tree, or has content that is neither tagged nor marked as an artifact (W3C techniques [PDF6](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF6), [PDF9](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF9), [PDF4](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF4)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 6.2-1, 7.1-11, 7.1-3, 7.20-2.

**Where:** The PDF page with untagged content, or the whole document when tagging is missing altogether.

## Who it affects

Screen reader users get text in whatever order the file stores it, with no headings, lists or tables to navigate by, and untagged text may be skipped or read twice. Reflow and text-to-speech in PDF readers break too.

## Tier

`likely`: an untagged PDF fails [1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) in practice, but a short PDF with one paragraph of plain text has little structure to lose.

## How to fix

Export a tagged PDF from the authoring tool (Word: **Save as PDF > Options > Document structure tags for accessibility**; InDesign: **Create Tagged PDF**), or add tags in Acrobat (**Accessibility > Autotag Document**, then check the result). Mark page numbers, running headers and decoration as artifacts.

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
