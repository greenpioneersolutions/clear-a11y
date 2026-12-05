---
id: pdf/wcag-machine
title: PDF fails a WCAG machine check
engine: engine-pdf
wcag: [1.3.1, 1.4.3, 1.4.4, 1.4.10, 2.4.9, 4.1.2]
tier: likely
---

# PDF fails a WCAG machine check

**Rule:** `pdf/wcag-machine` · **WCAG:** 1.3.1, 1.4.3, 1.4.4, 1.4.10, 2.4.9, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-pdf` (opt-in, needs veraPDF)

## What it catches

A check from veraPDF's experimental WCAG 2.2 machine profile failed. This rule only appears when `pdf.profile` points at that profile (see [PDF checks](../../pdf.md#the-wcag-22-machine-profile)). The finding carries the success criterion the check names: contrast (1.4.3), text size (1.4.4), reflow (1.4.10), link purpose (2.4.9), and structure and name checks (1.3.1, 4.1.2).

veraPDF rules (PDF/UA-1, ISO 14289-1): the WCAG 2.2 machine profile's own checks.

## Who it affects

Depends on the criterion; the finding's message has veraPDF's description.

## Tier

`likely`: the profile is experimental upstream.

## How to fix

Follow veraPDF's message in the finding; the check names the success criterion it tests.

## Examples

- Correct pattern: [`fixtures/site/pdf/accessible.pdf`](../../../fixtures/site/pdf/accessible.pdf) (linked from [`fixtures/site/pdf/ok.html`](../../../fixtures/site/pdf/ok.html))
- No seeded barrier yet: the fixture PDFs cover the most common failures; the mapping test checks this rule's veraPDF rules.

Turning PDF checks on, and their limits: [PDF checks](../../pdf.md).
