---
id: pdf/tag-structure
title: PDF tag tree is malformed
engine: engine-pdf
wcag: [1.3.1]
tier: likely
---

# PDF tag tree is malformed

**Rule:** `pdf/tag-structure` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

The tag tree mixes artifacts with tagged content, uses custom tags that are not mapped to standard PDF tags (or maps them in a loop, or remaps standard tags), has elements without a parent, notes without IDs, or annotations outside an `Annot` tag.

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.1-1, 7.1-2, 7.1-5, 7.1-6, 7.1-7, 7.1-12, 7.9-1, 7.9-2, 7.18.1-1.

## Who it affects

Assistive technology can't tell what a custom tag is, may read hidden artifacts aloud or skip real content.

## Tier

`likely`: these are structural errors veraPDF decides exactly, but their effect on people ranges from none to severe.

## How to fix

Map custom tags to the nearest standard tag in the RoleMap (Acrobat: **Tags > Options > Edit Role Map**), keep artifacts out of tagged content, and put annotations inside `Annot` tags.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
