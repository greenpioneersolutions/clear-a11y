---
id: pdf/document-title
title: PDF document title is missing or not shown
engine: engine-pdf
wcag: [2.4.2]
tier: likely
---

# PDF document title is missing or not shown

**Rule:** `pdf/document-title` · **WCAG:** 2.4.2 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

The PDF has no XMP metadata, no `dc:title` in it, or its viewer preferences don't set `DisplayDocTitle`, so viewers show the file name instead of the title (W3C technique [PDF18](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF18)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.1-8, 7.1-9, 7.1-10.

**Where:** The whole document.

## Who it affects

Screen reader users hear "Q3_final_v2.pdf" instead of a title when the PDF opens and when switching windows, and everyone has a harder time telling open documents apart.

## Tier

`likely`: a title in the document information dictionary alone still gives some viewers a title, so this isn't always a [2.4.2](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) failure.

## How to fix

Set a descriptive title (Acrobat: **File > Properties > Description > Title**; Word: **File > Info > Title** before exporting) and turn on **Initial View > Show: Document Title**.

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
