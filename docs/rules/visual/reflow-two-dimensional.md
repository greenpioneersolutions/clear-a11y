---
id: visual/reflow-two-dimensional
title: Horizontally scrolling region may not need two dimensions
engine: engine-visual
wcag: [1.4.10]
tier: needs-review
---

# Horizontally scrolling region may not need two dimensions

**Rule:** `visual/reflow-two-dimensional` · **WCAG:** 1.4.10 · **Tier:** `needs-review` · **Engine:** `engine-visual`

## What it catches

At 320 CSS px wide, a region of the page scrolls sideways (`overflow-x: auto | scroll` with content wider than the region), or an image-like element makes the page scroll. SC 1.4.10 allows two-dimensional scrolling only for content that needs it: data tables, maps, diagrams, code, toolbars, video. A row of text cards or a list of links does not.

The engine can't know what the content means, so it asks:

> At 320 CSS px wide, does this content need a two-dimensional layout (like a data table, map or diagram) to be understood?

Answer **no** and it's a 1.4.10 failure; **yes** and the two-dimensional exception applies, so this rule reports nothing for it.

## Who it affects

People who zoom in, and people on small screens. Sideways scrolling regions are easy to miss (the hidden content looks absent) and hard to operate without a precise pointer.

## How it's measured

At 320 × 256 CSS px the engine lists horizontally scrolling containers whose `scrollWidth` exceeds `clientWidth` by more than 1px. A container is treated as the SC exception, and not reported, when it is a `table`, `pre`, `code`, `role="grid" | "table" | "treegrid" | "toolbar" | "application"`, `math` or media (`img`, `svg`, `canvas`, `video`, `iframe`, `map`), or when such content inside it is itself wider than the container, so it is what scrolls. A small table or an icon inside a row of text cards doesn't make the row two-dimensional: that row is asked about. Image-like elements that widen the whole page are asked about too. Containers in open shadow roots are measured as well. A region of vertical text (`writing-mode: vertical-rl | vertical-lr`) no taller than the screen is not asked about: vertical text is read by scrolling sideways, so it scrolls in one direction. On a page written in vertical lines, which scrolls sideways by design, regions are not asked about, and an image-like element that makes the page scroll down is asked about instead ([`visual/reflow-vertical-text`](reflow-vertical-text.md)).

**Carousels.** A carousel whose own previous and next buttons move it is not asked about: people move through it one slide at a time. The engine looks for buttons that name the container in `aria-controls`, or else buttons near it (up to three levels up) whose name reads as previous or next ("Next slide", "Previous", or an arrow such as › or →). It presses the "next" one, and when the container's scroll position changes, the carousel works; the position is put back afterwards. A carousel without such buttons, or whose buttons don't move it, is still asked about.

**Limits.** Carousels that move their slides with CSS transforms instead of scrolling don't scroll sideways, so they are not measured here. Buttons named only with an icon and no accessible name aren't recognized.

## How to fix

If the content can be read in one column, let it wrap:

```css
#plans {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}
.plan {
  flex: 1 1 15rem;
}
```

If it truly needs two dimensions (a comparison table), keep the scroll container, and make it a labelled, focusable region so keyboard users can scroll it: `<div role="region" aria-labelledby="caption-id" tabindex="0">`.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA), including the exception for "parts of the content which require two-dimensional layout for usage or meaning".

## Examples

- Barrier: [`fixtures/site/visual/reflow-two-dimensional.html`](../../../fixtures/site/visual/reflow-two-dimensional.html) (plan cards in a sideways-scrolling row)
- Barrier: [`fixtures/site/visual/reflow-two-dimensional-small-table.html`](../../../fixtures/site/visual/reflow-two-dimensional-small-table.html) (the same row, with a small table that fits inside one card)
- Correct pattern: [`fixtures/site/visual/reflow-two-dimensional-ok.html`](../../../fixtures/site/visual/reflow-two-dimensional-ok.html) (wide data table in its own scroll region: no finding)
- Correct pattern: [`fixtures/site/visual/reflow-two-dimensional-carousel-ok.html`](../../../fixtures/site/visual/reflow-two-dimensional-carousel-ok.html) (a carousel with working Previous and Next buttons: no finding)
