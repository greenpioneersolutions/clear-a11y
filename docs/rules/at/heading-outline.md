---
id: at/heading-outline
title: Heading navigation reveals a broken outline
engine: engine-at
wcag: [1.3.1, 2.4.6]
tier: needs-review
---

# Heading navigation reveals a broken outline

**Rule:** `at/heading-outline` · **WCAG:** 1.3.1, 2.4.6 · **Tier:** `likely` (empty heading) or `needs-review` (skipped level) · **Engine:** `engine-at` (virtual screen reader)

## What it catches

The virtual screen reader navigates the page by heading from the top, the way a screen reader user presses H, and checks the outline it hears:

- **Empty heading** (`likely`, 1.3.1 and 2.4.6): a heading announced with no text, "heading, level 2". Usually an icon, an image without alt text, or an empty element styled as a divider.
- **Skipped level** (`needs-review`, 1.3.1): a heading more than one level deeper than the heading before it, h2 then h4. Going back up any number of levels is fine, and so is a page that starts below h1.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Screen reader users skim pages by heading and use levels to understand how sections nest. An empty heading is a stop that says nothing; a skipped level suggests a section that isn't there.

## Tier

An empty heading can't describe its section (2.4.6) and still claims a heading role (1.3.1), so it is `likely`. [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) doesn't require heading levels to be sequential, so a skipped level is `needs-review`: a person decides whether the level matches the structure.

## Evidence

`evidence.announcement` is what heading navigation says at the heading; `evidence.data.outline` is the whole outline it heard, indented by level.

## How to fix

Give every heading text, and pick levels for structure, not for size:

```html
<!-- before -->
<h2>Description</h2>
<h4>Specifications</h4>
<h2><span class="icon"></span></h2>
<!-- after -->
<h2>Description</h2>
<h3 class="small-heading">Specifications</h3>
<h2>Reviews</h2>
```

## Examples

- Barrier: [`fixtures/site/at/heading-outline.html`](../../../fixtures/site/at/heading-outline.html)
- Correct pattern: [`fixtures/site/at/heading-outline-ok.html`](../../../fixtures/site/at/heading-outline-ok.html)
