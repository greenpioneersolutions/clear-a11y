---
id: pdf/table-structure
title: PDF table structure is broken
engine: engine-pdf
wcag: [1.3.1]
tier: likely
---

# PDF table structure is broken

**Rule:** `pdf/table-structure` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A `Table` tag holds something other than rows (`TR`) or row groups, cells sit outside rows, rows have different numbers of cells, cells overlap, or header cells (`TH`) have no `Scope` and the table gives no `Headers`/`ID` links (W3C technique [PDF6](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF6)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.2-3 to 7.2-16, 7.2-36 to 7.2-39, 7.2-41 to 7.2-43, 7.5-1, 7.5-2.

**Where:** The whole document (tables are in the tag tree).

## Who it affects

Screen reader users can't move by row and column, and don't hear which header a cell belongs to, so numbers lose their meaning.

## Tier

`likely`: the structure is checked exactly, but a person should confirm the tagged table matches the visual one.

## How to fix

Tag tables as `Table` > `TR` > `TH`/`TD`, give header cells a `Scope` (Row or Column) in Acrobat's Table Editor, and keep rows the same length (use row and column spans for merged cells).

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
