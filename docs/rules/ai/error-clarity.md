---
id: ai/error-clarity
title: Error message does not say how to fix the input
engine: ai-error-clarity
wcag: [3.3.3]
tier: likely
---

# Error message does not say how to fix the input

**Rule:** `ai/error-clarity` · **WCAG:** 3.3.3 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-error-clarity` · **Off by default** (needs an AI provider)

## What it catches

An error message that names a problem but doesn't say how to fix it ("Invalid input", "Error 42"), when the site knows what it expects.

**Candidates:** messages tied to `aria-invalid` fields (`aria-errormessage`, `aria-describedby`), alerts, and error-looking elements, in `form-invalid` states only (the state explorer submits the form empty or with invalid values).

**Sent to the model:** the message, the field's label and type, and its constraints (pattern, length, min and max). Never the values typed.

Errors that are not announced or not tied to the field are deterministic rules in the states and at layers.

## Who it affects

Everyone who makes a mistake, and especially people with cognitive disabilities and screen reader users, who can't scan the form for clues.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 3.3.3](https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html).

## How to fix

Say what is wrong and how to fix it.

```html
<!-- Before -->
<p id="dob-error">Invalid date of birth.</p>
<!-- After -->
<p id="dob-error">Enter your date of birth as DD/MM/YYYY, for example 21/04/1990.</p>
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Barrier: [`fixtures/site/wcag/3-3-3-error-suggestion.html`](../../../fixtures/site/wcag/3-3-3-error-suggestion.html)
- Correct pattern: [`fixtures/site/wcag/3-3-3-error-suggestion-ok.html`](../../../fixtures/site/wcag/3-3-3-error-suggestion-ok.html)
