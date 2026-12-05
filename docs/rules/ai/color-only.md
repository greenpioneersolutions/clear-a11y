---
id: ai/color-only
title: Meaning may be conveyed by color alone
engine: ai-color-only
wcag: [1.4.1]
tier: likely
---

# Meaning may be conveyed by color alone

**Rule:** `ai/color-only` · **WCAG:** 1.4.1 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-color-only` · **Off by default** (needs an AI provider)

## What it catches

Information that may only be given by color: inline links with no underline, border, weight or icon; labels marked required only by color; status dots, chips and badges with no text or name.

**Sent to the model:** the element's text, its color and the surrounding text color, their contrast ratio, and the nearby text.

Link contrast against the surrounding text is measured without AI in the visual layer.

## Who it affects

People with color vision deficiencies, people using high-contrast or monochrome displays, and screen reader users when the color carries the meaning.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html).

## How to fix

Add a cue that doesn't depend on color: underline links in text, write "(required)", put a text label or icon on status indicators.

```html
<!-- Before -->
<a href="/terms" style="text-decoration:none;color:#0b5">terms</a>
<!-- After -->
<a href="/terms">terms</a>
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Correct pattern: [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html)
