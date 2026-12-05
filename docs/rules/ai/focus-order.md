---
id: ai/focus-order
title: Focus order may not preserve meaning in a non-linear layout
engine: ai-focus-order
wcag: [2.4.3]
tier: likely
---

# Focus order may not preserve meaning in a non-linear layout

**Rule:** `ai/focus-order` · **WCAG:** 2.4.3 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-focus-order` · **Off by default** (needs an AI provider)

## What it catches

A sequential focus order (positive `tabindex` first, then DOM order) that moves backward in reading order or switches between columns, where code can't tell whether the order still makes sense.

**Sent to the model:** the focus stops in order with their names, roles and positions. The finding carries the focus path as evidence.

Measured backward jumps are caught without AI by [`keyboard/focus-order-backward`](../keyboard/focus-order-backward.md).

## Who it affects

Keyboard users and screen reader users follow the focus order. When it jumps around the page, they lose the thread of a form or a task.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 2.4.3](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html).

## How to fix

Make the DOM order match the visual and task order: remove positive `tabindex` values, reorder the markup instead of repositioning it with CSS.

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Measured backward jumps are deterministic: see [`keyboard/focus-order-backward`](../keyboard/focus-order-backward.md).
- Correct pattern: [`fixtures/site/keyboard/focus-order-backward-ok.html`](../../../fixtures/site/keyboard/focus-order-backward-ok.html)
