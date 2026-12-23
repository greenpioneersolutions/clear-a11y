---
id: at/heading-outline
title: Heading navigation reveals a broken outline
engine: engine-at
wcag: [1.3.1, 2.4.6]
tier: needs-review
---

# Heading navigation reveals a broken outline

**Rule:** `at/heading-outline` · **WCAG:** 1.3.1, 2.4.6 · **Tier:** `likely` (empty heading) or `needs-review` (one outline question per page) · **Engine:** `engine-at` (virtual screen reader)

## What it catches

The virtual screen reader navigates the page by heading from the top, the way a screen reader user presses H, and checks the outline it hears:

- **Empty heading** (`likely`, 1.3.1 and 2.4.6): a heading announced with no text, "heading, level 2". Usually an icon, an image without alt text, or an empty element styled as a divider. Reported on each such heading.
- **Skipped level** (1.3.1): a heading more than one level deeper than the heading before it, h2 then h4. Going back up any number of levels is fine, and so is a page that starts below h1. A skip from the page's title heading to the only other heading on the page (an h1, then a single h4 and its content) is a lone skip: with no sibling or child sections, the missing h2 and h3 leave no hole a heading user could get lost in, so it is listed in the outline question when something else asks it, but never asks it alone. When the skipped heading sits among other sections (h2 "Description", h4 "Specifications", h2 "Reviews"), it asks.
- **Repeated heading** (2.4.6): a short heading (up to four words) with the same words twice at the same level in one section, for example two h2 "Details" under the product name. The same heading in different sections ("Price" under each of two shoes) is fine, and so is a long heading that repeats because a list repeats its content (two search results with the same title).
- **Numbered or template wording** (2.4.6): a generic word with a number ("Section 1", "Part II", "Item 3"), or text left over from a template ("Heading", "Heading 2", "Title", "Untitled", "Lorem ipsum"). Template text gets its own `likely` finding on each heading from [`at/template-text-left`](template-text-left.md), so here it is only listed.

The last three are asked as **one question per page**, not one per heading: the finding sits on the first heading with a problem, lists every problem in its message and evidence, and asks "Does each heading say what its section is about, with a level that matches how the sections nest?". Vague words on their own ("More", "Details", "Info"), template text and a lone skip are listed in that question when it is asked, but never ask it alone: in a small panel, "Details" can be clear enough, and template text is already its own finding. Whether a specific heading fits its section ("Weather" over opening hours) is left to the AI judge [`ai/descriptive-headings-labels`](../ai/descriptive-headings-labels.md).

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Screen reader users skim pages by heading and use levels to understand how sections nest. An empty heading is a stop that says nothing; a skipped level suggests a section that isn't there; two headings with the same words, or headings like "Section 1", don't say which section holds what they are looking for. People with cognitive disabilities and anyone scanning the page rely on the same words.

## Tier

An empty heading can't describe its section (2.4.6) and still claims a heading role (1.3.1), so it is `likely`. [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) doesn't require heading levels to be sequential, and [Understanding 2.4.6](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) allows short headings when the context makes them clear, so the rest is `needs-review`: one question per page, tagged 1.3.1 when a level is skipped and 2.4.6 when the wording is in question.

## Evidence

`evidence.announcement` is what heading navigation says at the heading the finding sits on. `evidence.data.outline` is the whole outline it heard, indented by level; `evidence.data.problems` lists each problem (kind, heading, level, selector; a skipped level also has `from`, `to` and, for a lone skip, `lone: true`); `evidence.data.sections` lists every heading with `lead`, the first sentence the reader read under it.

In [guided review](../../review.md#titles-headings-and-labels), the panel on the live page shows this outline under the question, indented by level, with the start of each section and a note on each heading the check is asking about.

## How to fix

Give every heading text that names its section, and pick levels for structure, not for size. The finding's fix quotes the first sentence of each vague section as a starting point for a better heading.

```html
<!-- before -->
<h2>Section 1</h2>
<p>Orders usually arrive in 3 to 5 working days.</p>
<h2>Details</h2>
<p>The upper is recycled mesh.</p>
<h2>Details</h2>
<p>Rinse off mud with cold water.</p>
<h4>Specifications</h4>
<h2><span class="icon"></span></h2>
<!-- after -->
<h2>Delivery times</h2>
<p>Orders usually arrive in 3 to 5 working days.</p>
<h2>Materials</h2>
<p>The upper is recycled mesh.</p>
<h2>Care</h2>
<p>Rinse off mud with cold water.</p>
<h3 class="small-heading">Specifications</h3>
<h2>Reviews</h2>
```

## Examples

- Barrier: [`fixtures/site/at/heading-outline.html`](../../../fixtures/site/at/heading-outline.html) (empty heading, skipped level), [`fixtures/site/at/heading-outline-duplicate.html`](../../../fixtures/site/at/heading-outline-duplicate.html) (repeated heading), [`fixtures/site/wcag/2-4-6-headings-labels.html`](../../../fixtures/site/wcag/2-4-6-headings-labels.html) ("Section 1", "Section 2")
- Correct pattern: [`fixtures/site/at/heading-outline-ok.html`](../../../fixtures/site/at/heading-outline-ok.html), [`fixtures/site/at/heading-outline-duplicate-ok.html`](../../../fixtures/site/at/heading-outline-duplicate-ok.html) (short headings, the same ones in different sections), [`fixtures/site/at/heading-outline-lone-skip-ok.html`](../../../fixtures/site/at/heading-outline-lone-skip-ok.html) (an h1, then a single h4: a lone skip that doesn't ask)
