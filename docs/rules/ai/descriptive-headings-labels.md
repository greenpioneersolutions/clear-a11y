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

Headings, labels, legends and button text that may not describe their topic or purpose. Code picks the candidates; the model only judges the ones code sends. An item is sent when it has enough of these signals:

- **Vague words**, after numbering is stripped: "Info", "Details", "More", and also "Section 2", "Step 3", "Tab 1" or "Part II".
- **Numbers only**, or the **same text** as another heading or label on the page.
- **One word over real content**: a one-word heading with at least six words of text under it ("Weather" over opening hours).
- **Heading and section mismatch**: a heading whose topic words don't appear anywhere in a section of three or more sentences.
- **Label and field mismatch**: a one-word label that shares no word with the field's `name` or `autocomplete` ("Menu" on `name="fname" autocomplete="given-name"`).

Labels include names from `aria-label` and `aria-labelledby` on form fields, not just `<label>` elements. Buttons are sent only for vague or numbered text ("More", "Button 2"); repeated button names are [`voice/ambiguous-name`](../voice/ambiguous-name.md)'s.

**Sent to the model:** the text, its kind and level, and the other texts of the same kind on the page. For headings, the start of the section and its first sentence, plus the **word-overlap score** (below). For labels, the field type, `name` and `autocomplete`, and whether the name comes from ARIA.

### The word-overlap score

For each heading, code counts how many of its topic words appear in the section under it (the text up to the next heading). Numbers, words like "the" or "your", and words that name a part of a page ("section", "info", "more") aren't topic words, and plurals and "-ing" forms are matched loosely ("Returns" matches "return"). The judge gets the score (shared words over topic words, 0 to 1), the shared words, the number of topic words and the number of sentences in the section.

The score is evidence, never a finding on its own: a clear "Reviews" heading can share no words with the quotes under it. A low score decides only whether the judge is asked, and a `needs-review` question quotes it, for example "The heading's one topic word does not appear in the section below it, which starts "We are open Monday to Friday…". Does the heading "Weather" describe the topic or purpose of its section?".

Missing labels and empty headings are deterministic rules in the static and at layers. Duplicate and wordless field labels, labels that don't match the field's attributes, and template text are engine-at rules too.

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

## Measuring it

The benchmark's mock run (`bench:run -- --ai=mock`) answers this judge from synthetic recordings in `packages/test-utils/recordings/ai/`, including one per heading of the seeded `wcag/2-4-6-headings-labels` page. A mock run shows the candidates and the evidence reach the judge; it says nothing about how well a real model judges them. Recall and precision with a real model wait for the recorded external AI run (#116).

## Examples

- Seeded: [`fixtures/site/wcag/2-4-6-headings-labels.html`](../../../fixtures/site/wcag/2-4-6-headings-labels.html)
- Correct pattern: [`fixtures/site/wcag/2-4-6-headings-labels-ok.html`](../../../fixtures/site/wcag/2-4-6-headings-labels-ok.html), [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html)
