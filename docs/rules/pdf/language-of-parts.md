---
id: pdf/language-of-parts
title: PDF alternative text, bookmark or field has no language
engine: engine-pdf
wcag: [3.1.2]
tier: likely
---

# PDF alternative text, bookmark or field has no language

**Rule:** `pdf/language-of-parts` · **WCAG:** 3.1.2 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

Alternative text, `ActualText`, expansion text, bookmarks (outlines), annotation descriptions or form field names have no determinable language (W3C technique [PDF19](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF19)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.2-2, 7.2-21 to 7.2-25, 7.2-30 to 7.2-32.

## Who it affects

Screen readers may pronounce those texts with the wrong rules.

## Tier

`likely`: setting the document language usually fixes these too, so they often repeat `pdf/language`.

## How to fix

Set the document language; add a `Lang` entry to parts written in another language.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
