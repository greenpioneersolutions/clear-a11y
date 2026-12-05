---
id: pdf/alt-text
title: PDF formula, media or annotation without a text alternative
engine: engine-pdf
wcag: [1.1.1]
tier: likely
---

# PDF formula, media or annotation without a text alternative

**Rule:** `pdf/alt-text` · **WCAG:** 1.1.1 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A `Formula` tag without `Alt`, a media clip without an `Alt` description, or an annotation (other than a link or form field) without a `Contents` description.

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.7-1, 7.18.6.2-2, 7.18.1-2 (annotations other than links).

**Where:** The PDF page of the annotation, or the whole document for tagged formulas.

## Who it affects

Screen reader users miss the formula, the media or the note the annotation adds.

## Tier

`likely`: the check is deterministic, but some annotations are incidental (comments left from review) and a person should decide whether they need a description or should be removed.

## How to fix

Add `Alt` text to Formula tags (MathML in the source helps in tools that support it), an `Alt` to media clips, and a `Contents` description to annotations, or delete annotations that are review leftovers.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
