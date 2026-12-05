---
id: pdf/list-structure
title: PDF list or table of contents structure is broken
engine: engine-pdf
wcag: [1.3.1]
tier: likely
---

# PDF list or table of contents structure is broken

**Rule:** `pdf/list-structure` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A list isn't tagged as `L` > `LI` > `Lbl`/`LBody`, or a table of contents isn't `TOC` > `TOCI` (W3C technique [PDF21](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF21)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.2-17 to 7.2-20, 7.2-26 to 7.2-28, 7.2-40.

## Who it affects

Screen readers don't announce a list or how many items it has, so steps and options run together.

## Tier

`likely`: structural and exact, but a person should confirm the tags match what is visually a list.

## How to fix

Tag lists as `L` with `LI` items containing `Lbl` (the bullet or number) and `LBody`, and tables of contents as `TOC` with `TOCI` items.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
