---
id: ai/descriptive-headings-labels
title: Heading or label does not describe its topic or purpose
engine: ai-descriptive-headings-labels
wcag: [2.4.6]
tier: likely
---

# Heading or label does not describe its topic or purpose

**Rule:** `ai/descriptive-headings-labels` · **WCAG:** 2.4.6 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-descriptive-headings-labels` · **Off by default** (needs an AI provider)

## What it catches

Headings, labels and legends that may not describe their topic or purpose: vague words ("Info", "Details", "More"), numbers only, one word, or the same text used twice.

**Sent to the model:** the text, its kind and level, the content that follows (for headings) or the control type (for labels), and the other headings on the page.

Missing labels and empty headings are deterministic rules in the static and at layers.

## Who it affects

Screen reader users jump between headings and form fields; vague headings and labels make them read everything to find their way. People with cognitive disabilities rely on clear headings too.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 2.4.6](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html).

## How to fix

Say what the section is about or what to enter.

```html
<!-- Before -->
<h2>Section 2</h2>
<!-- After -->
<h2>Delivery and returns</h2>
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Correct pattern: [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html)
