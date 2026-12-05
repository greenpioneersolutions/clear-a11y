---
id: ai/label-in-name
title: Accessible name may not match the visible label
engine: ai-label-in-name
wcag: [2.5.3]
tier: likely
---

# Accessible name may not match the visible label

**Rule:** `ai/label-in-name` · **WCAG:** 2.5.3 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-label-in-name` · **Off by default** (needs an AI provider)

## What it catches

A control whose accessible name (from `aria-label` or `aria-labelledby`) may not contain its visible label, in the cases code can't decide: the visible label is a symbol ("×", "→"), or it only partly overlaps the name ("Qty 2" vs "Quantity 2").

**Sent to the model:** the visible text, the accessible name, the role and the nearby text.

Clear mismatches are caught without AI by [`at/label-in-name`](../at/label-in-name.md).

## Who it affects

Speech-input users say what they see ("click Qty"). If the accessible name doesn't contain it, the command does nothing.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html).

## How to fix

Start the accessible name with the visible label, or remove `aria-label` so the visible text is the name.

```html
<!-- Before -->
<button aria-label="Quantity 2">Qty 2</button>
<!-- After -->
<button aria-label="Qty 2, quantity">Qty 2</button>
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Exact mismatches are deterministic: see [`at/label-in-name`](../at/label-in-name.md).
- Correct pattern: [`fixtures/site/at/label-in-name-ok.html`](../../../fixtures/site/at/label-in-name-ok.html)
