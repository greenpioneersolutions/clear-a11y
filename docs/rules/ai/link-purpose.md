---
id: ai/link-purpose
title: Link purpose is unclear in context
engine: ai-link-purpose
wcag: [2.4.4]
tier: likely
---

# Link purpose is unclear in context

**Rule:** `ai/link-purpose` · **WCAG:** 2.4.4 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-link-purpose` · **Off by default** (needs an AI provider)

## What it catches

A link whose purpose can't be determined from its text together with its context: generic text ("Click here", "More"), URL text, one- or two-character text, or the same text as a link to a different place.

Generic text is the shared phrase list the runtime rules use (`@clear-a11y/core`, picked by the link's `lang`: English, plus Spanish, French or German on a page in that language), plus "View", "Download" and "Start", which are vague often enough to be worth asking a model about.

**Sent to the model:** the link text, its accessible description, the text of the enclosing paragraph or list item, the nearest heading and the destination path (no host or query string).

Generic link text with no context is caught without AI by [`at/link-text-generic`](../at/link-text-generic.md) (the same generic text for different places) and [`at/link-purpose-unclear`](../at/link-purpose-unclear.md) (a lone generic link, or a name with no letters, with no context); the same specific name for different places is asked about by [`at/link-same-name-different-destination`](../at/link-same-name-different-destination.md).

## Who it affects

Screen reader users often move through a list of links. "Click here" three times tells them nothing.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 2.4.4](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html).

## How to fix

Make the link text say where it goes, or put the missing context in the same sentence, list item or an `aria-describedby` description.

```html
<!-- Before -->
<p>Our 2025 annual report is out. <a href="/report-2025.pdf">Click here</a>.</p>
<!-- After -->
<p><a href="/report-2025.pdf">Download the 2025 annual report (PDF, 2 MB)</a></p>
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Barrier: [`fixtures/site/ai/link-purpose.html`](../../../fixtures/site/ai/link-purpose.html)
- Correct pattern: [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html)
