---
id: pdf/form-field
title: PDF form field has no name
engine: engine-pdf
wcag: [4.1.2]
tier: likely
---

# PDF form field has no name

**Rule:** `pdf/form-field` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A form field has no tooltip (`TU`) and its widgets have no alternative description, or the widget isn't inside a `Form` tag (W3C techniques [PDF10](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF10) and [PDF12](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF12)).

veraPDF rules (PDF/UA-1, ISO 14289-1): 7.18.1-3, 7.18.4-1, 7.18.4-2.

## Who it affects

Screen readers announce "edit text" without saying what to enter, and the field may be skipped in the reading order.

## Tier

`likely`: exact checks; whether the name is useful needs a person.

## How to fix

Give every field a tooltip that names it (Acrobat: field **Properties > General > Tooltip**) and tag its widget with a `Form` tag.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
