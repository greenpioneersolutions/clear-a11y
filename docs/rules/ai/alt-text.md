---
id: ai/alt-text
title: Alt text does not convey the image
engine: ai-alt-text
wcag: [1.1.1]
tier: likely
---

# Alt text does not convey the image

**Rule:** `ai/alt-text` · **WCAG:** 1.1.1 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-alt-text` · **Off by default** (needs an AI provider)

## What it catches

An image whose alt text exists, so rules scanners pass it, but does not convey what the image shows or does on this page: an alt that names the wrong thing, a list of keywords, a placeholder, or an image inside a link whose alt and link text together don't say where the link goes.

**Candidates:** visible `img` with non-empty `alt`, `input type="image"`, and `role="img"` with `aria-label`, in the default state, up to `ai.maxCandidatesPerJudge` per page.

**Sent to the model:** the alt text, the element type, the file name (not the URL), the rendered size, the other text of an enclosing link or button, the figure caption, the text of the enclosing paragraph or list item, the nearest heading before it and the page title. With `ai.images` on (the default), a PNG crop of the image itself, never the whole page.

Each image is judged on its own. How the images work together is [`ai/alt-text-set`](alt-text-set.md)'s question. File names and placeholders are caught without AI by [`at/alt-text-suspicious`](../at/alt-text-suspicious.md).

## Who it affects

Screen reader and braille display users get the alt text instead of the image. When it says the wrong thing, they miss the content or the function.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or text that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)). See [Understanding 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html).

## How to fix

Say what the image shows or does in this context. Use `alt=""` when the image is purely decorative.

```html
<!-- Before -->
<img src="team.jpg" alt="IMG_2041.jpg" />
<!-- After -->
<img src="team.jpg" alt="The five members of the support team in the Leeds office" />
```

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested text, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Barrier: [`fixtures/site/ai/alt-filename.html`](../../../fixtures/site/ai/alt-filename.html), [`fixtures/site/ai/prompt-injection.html`](../../../fixtures/site/ai/prompt-injection.html)
- Correct pattern: [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html)
