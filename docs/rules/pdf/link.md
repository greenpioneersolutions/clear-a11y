---
id: pdf/link
title: PDF link is not tagged or has no description
engine: engine-pdf
wcag: [2.4.4, 4.1.2]
tier: likely
---

# PDF link is not tagged or has no description

**Rule:** `pdf/link` · **WCAG:** 2.4.4, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A link annotation is not inside a `Link` tag, or has no `Contents` description (W3C techniques [PDF11](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF11) and [PDF13](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF13)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.18.5-1, 7.18.5-2, 7.18.1-2 (on links).

**Where:** The PDF page with the link.

## Who it affects

Screen readers announce the link without a role or with no purpose ("link"), and keyboard users may not reach it.

## Tier

`likely`: the link text around the annotation may already make its purpose clear, which is enough for [2.4.4](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html).

## How to fix

Tag every link with a `Link` tag that holds the link text and the link annotation (an object reference), and give the annotation a `Contents` description of where it goes. Authoring tools do this when links are made with their link feature rather than drawn on afterwards.

## Examples

- Barrier: [`fixtures/site/pdf/barriers.pdf`](../../../fixtures/site/pdf/barriers.pdf) (built by [`fixtures/scripts/build-pdfs.mjs`](../../../fixtures/scripts/build-pdfs.mjs), linked from [`fixtures/site/pdf/reports.html`](../../../fixtures/site/pdf/reports.html))
- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
