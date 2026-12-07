---
id: ai/judges
title: AI judges
engine: ai-judges
---

# AI judges

**Package:** `@clear-a11y/ai` · **Engines:** `ai-<judge>` · **Tiers:** `likely` or `needs-review`, never `violation` · **Off by default** (provider `none`)

The AI judges answer the questions a human auditor answers by reading, not measuring. Each judge works the same way:

1. **Deterministic candidate selection.** Code reads the live page (read-only) and picks the few elements worth asking about, most suspicious first, capped per judge (`ai.maxCandidatesPerJudge`) and per page (`ai.maxCallsPerPage`). Clear cases code can decide on its own are not sent: they are deterministic rules elsewhere (for example `at/alt-text-suspicious`, `at/link-text-generic`, `at/label-in-name`).
2. **One narrow question per candidate**, from a versioned prompt file (`packages/ai/prompts/<judge>.v1.md`) plus the shared system prompt. Page data goes only inside a delimited `<page_data>` block.
3. **A schema-validated verdict**: `{ verdict: pass | fail | uncertain, confidence, reason }`, plus `suggestion` when `ai.recommend` is on (the schema sent to the model only has that field then).
4. **Mapping**: `fail` with confidence ≥ `ai.likelyThreshold` (0.7) → `likely`; lower-confidence `fail`, `uncertain` and invalid output → `needs-review` with a yes/no question; `pass` → nothing. Candidate text that looks like instructions to an AI is always at least `needs-review`.

**Set judges** review several elements together, because some problems only show when you read them in order. [`ai/alt-text-set`](alt-text-set.md) sends all of a page's images in one request; [`ai/aria-communication`](aria-communication.md) sends the page's suspicious ARIA labels, descriptions and messages, including those engine-at heard announced after pressing buttons and submitting forms (ADR 0018). The verdict adds `items`, one per element (`{ item, verdict, confidence, issue?, reason, suggestion? }`), and each element gets its own finding with the same tier rules. Elements judged sufficient are recorded as passes ("checked: sufficient", ADR 0003 pass records; AI passes never resolve another engine's finding). If anything in the request looks like instructions to an AI, no element of the set is recorded as a pass.

Every finding carries the judge, prompt version, provider, model, verdict and reason in `evidence.data`, an HTML snippet, and (for `likely`) a screenshot crop.

| Rule                             | WCAG                       | Candidates                                                                                                                                                                                                                                                                                                                                                                              | Runs in                       |
| -------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `ai/alt-text`                    | 1.1.1                      | Visible `img` with non-empty alt, `input type=image`, `role=img` with `aria-label`. Sends alt, file name, size, link text, caption, nearby text, heading and an image crop.                                                                                                                                                                                                             | default state                 |
| `ai/alt-text-set`                | 1.1.1                      | Set judge: every content image of a page with two or more (including `alt=""`), one request. Sends each alt with its file name, size, link, caption, nearby text, reading order and up to 8 crops.                                                                                                                                                                                      | default state                 |
| `ai/label-in-name`               | 2.5.3                      | Controls named by `aria-label`/`aria-labelledby` whose visible label is a symbol ("×", "→") or only partly overlaps the name ("Qty 2" vs "Quantity 2").                                                                                                                                                                                                                                 | default state                 |
| `ai/link-purpose`                | 2.4.4                      | Links with generic text, URL text, one- or two-character text, or the same text as a link to another place. Sends the paragraph/list item, heading, description and destination path.                                                                                                                                                                                                   | default state                 |
| `ai/descriptive-headings-labels` | 2.4.6                      | Headings, labels and legends that are vague ("Info", "Details"), numeric, one word, or duplicated. Sends following content and the other headings.                                                                                                                                                                                                                                      | default state                 |
| `ai/error-clarity`               | 3.3.3                      | Messages tied to `aria-invalid` fields (`aria-errormessage`, `aria-describedby`), alerts and error-looking elements. Sends the field label, type and constraints (pattern, length, min/max), never values.                                                                                                                                                                              | `form-invalid` only           |
| `ai/color-only`                  | 1.4.1                      | Inline links with no underline/border/weight/icon cue; labels marked only by color; status dots, chips and badges with no text or name. Sends colors and their contrast.                                                                                                                                                                                                                | default state                 |
| `ai/focus-order`                 | 2.4.3                      | The sequential focus order (tabindex, then DOM order) when it moves backward in reading order or switches between columns. Sends stop names, roles and positions; the finding carries the focus path.                                                                                                                                                                                   | default state                 |
| `ai/aria-communication`          | 2.4.6, 4.1.2, 3.3.1, 4.1.3 | Set judge: labels that are generic or differ from the visible text, descriptions that point elsewhere ("See above"), and status, alert and live region messages that are generic, very short or name a step without a position. Asks: does it communicate, is it right for this control or state, does it help the user follow the process. Status messages are `needs-review` at most. | default state, `form-invalid` |

**Native apps.** App scans (`clear-a11y scan app://…`) have one judge of their own, [`ai/native-label-quality`](native-label-quality.md) (WCAG 2.4.6, 1.1.1). It works the same way, but its candidates come from the app screen's accessibility tree instead of a web page: up to 20 labeled controls and images a screen reader stops on, each asked "does this label say what the control does, or what the image shows?". It never runs on web pages, and the web judges never run on app screens. `ai.judges` is one list for both: leave it empty to run every judge, or list `native-label-quality` next to the web judges you want.

## Who they help

Screen reader users (alt text, link purpose, headings, error messages, focus order, ARIA labels and messages), speech-input users (label in name, ARIA labels), people with color vision deficiencies (color-only) and people with cognitive disabilities (error messages, headings).

## Why never `violation`

These are judgment calls. W3C's Understanding documents describe them in terms of purpose and meaning ([1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html), [2.4.4](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html), [2.4.6](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html), [3.3.3](https://www.w3.org/WAI/WCAG22/Understanding/error-suggestion.html), [1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), [2.4.3](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html), [2.5.3](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html)). A model can be wrong, so AI findings never fail CI on their own: the runner caps every `ai-*` finding at `likely` unless a deterministic engine reports the same violation on the same element.

## How to fix

Each finding's `fix` is the judge's general advice. With `ai.recommend` on (`--recommend`), the model also writes a concrete suggestion (better alt text, link text, label or message). It goes in `evidence.data.recommendation` with `aiGenerated: true`, the provider and the model, and `fix` starts with `AI-generated suggestion: "…"`. The HTML report shows it as a separate "AI-generated suggestion", SARIF as `properties.suggestion` with `aiGenerated`. It never changes the tier ([ADR 0020](../../adr/0020-ai-recommendations.md)).

## Configure

See [`docs/providers.md`](../../providers.md) and the options table in [`packages/ai/README.md`](../../../packages/ai/README.md).

## Measuring

The default benchmark runs with provider `none`, so its numbers never include AI. `pnpm nx run bench:run -- --ai=mock` adds the AI layer with the mock provider answering from the synthetic recorded responses in `packages/test-utils/recordings/ai/`; its report says so at the top. That proves the plumbing (candidate selection, mapping, hardening), not model quality. Real AI recall must be measured with a real provider and reported with the provider and model named.

## Rules

One page per judge: [`ai/alt-text`](alt-text.md), [`ai/alt-text-set`](alt-text-set.md), [`ai/label-in-name`](label-in-name.md), [`ai/link-purpose`](link-purpose.md), [`ai/descriptive-headings-labels`](descriptive-headings-labels.md), [`ai/error-clarity`](error-clarity.md), [`ai/color-only`](color-only.md), [`ai/focus-order`](focus-order.md), [`ai/aria-communication`](aria-communication.md). Native apps: [`ai/native-label-quality`](native-label-quality.md).

## Examples

- [`fixtures/site/ai/alt-filename.html`](../../../fixtures/site/ai/alt-filename.html), [`fixtures/site/ai/link-purpose.html`](../../../fixtures/site/ai/link-purpose.html), [`fixtures/site/ai/prompt-injection.html`](../../../fixtures/site/ai/prompt-injection.html)
- Image sets: [`fixtures/site/ai/image-set-redundant.html`](../../../fixtures/site/ai/image-set-redundant.html), [`image-set-steps.html`](../../../fixtures/site/ai/image-set-steps.html), [`image-set-decorative.html`](../../../fixtures/site/ai/image-set-decorative.html), [`image-set-injection.html`](../../../fixtures/site/ai/image-set-injection.html)
- Correct patterns: [`fixtures/site/ai/ok.html`](../../../fixtures/site/ai/ok.html), [`fixtures/site/ai/image-set-ok.html`](../../../fixtures/site/ai/image-set-ok.html)
