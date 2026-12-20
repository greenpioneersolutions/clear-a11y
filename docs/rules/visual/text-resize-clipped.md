---
id: visual/text-resize-clipped
title: Text clipped at 200% text size
engine: engine-visual
wcag: [1.4.4]
tier: violation
---

# Text clipped at 200% text size

**Rule:** `visual/text-resize-clipped` · **WCAG:** 1.4.4 · **Tier:** `violation` (zoom) / `likely` (text-only) / `needs-review` (clean truncation) · **Engine:** `engine-visual`

## What it catches

When text is enlarged to 200%, part of it disappears because a box has a fixed size and `overflow: hidden` (or `clip`), often with `text-overflow: ellipsis`. Typical cases: a button with a fixed width and `white-space: nowrap`, a card description with a fixed height.

## Who it affects

People with low vision who use browser zoom or a larger default text size. The clipped words are simply gone for them.

## How it's measured

The engine measures every element that clips its content and contains visible text (`scrollWidth`/`scrollHeight` against `clientWidth`/`clientHeight`), then measures again after resizing:

1. **200% zoom equivalent** (`violation`). Browser zoom at 200% gives the page half as many CSS pixels, so the engine lays the page out at half the viewport (640 × 400 for the 1280 × 800 desktop viewport). When the viewport is wider than 1024px, it also lays the page out at 512 × 320, which is 200% zoom of a 1024 × 640 window: a box can hold its text at 640px and still cut it off at 512px. The evidence names the layout (`layout`) and the window it stands for (`window`). Only runs when the scan viewport is at least 1024px wide.
2. **Text-only resize** (`likely`). Chromium has no text-only zoom switch, so the engine doubles every element's computed `font-size` with inline styles (root and body included, so `rem` sizes scale too). This can break layouts that browser zoom would handle, which is why it's only `likely`.

**Clean truncation** (`needs-review`, in either mode). Two kinds of clipping cut text at a clean edge: a single line that can't wrap (`white-space: nowrap`) and ends in an ellipsis (`text-overflow: ellipsis`), and a box no taller than one line (`line-height` at least the box's height). W3C ACT rule [59br37](https://www.w3.org/WAI/standards-guidelines/act/rules/59br37/) passes both. They still lose content when the full text isn't available another way, which CSS can't show, so the engine asks: "Can people still get the full text another way?" Text cut off mid-line, or a box taller than one line, stays `violation`.

An element is reported when it hides more than 2px more content after resizing than before. Text that was already cut off and gets cut off further counts too. So does a box that only starts clipping in the resized layout, for example because a media query gives it a fixed height and `overflow: hidden` at narrow widths (ACT 59br37 Failed Example 3): the engine records which elements showed text before resizing, and treats such a box as hiding nothing before. Its evidence says `before: "not clipping"`. Elements the page creates or replaces during the resize are ignored, because they can't be compared. Boxes in open shadow roots and same-origin frames are measured too. Visually hidden elements (1px boxes, `clip: rect(0 0 0 0)`) are skipped. All styles and the viewport are restored afterwards.

**Also cut off at 320 CSS px.** A box cut off at a 200% zoom layout is usually cut off at 320 CSS px wide (400% zoom) too, which also fails SC 1.4.10 Reflow. The engine then reports it once, here: the finding adds `1.4.10` to its criteria and says so in its message, because the cause and the fix are the same. Boxes that only cut off their text at 320 px are reported by [`visual/reflow-clipped`](reflow-clipped.md).

**Limits.** Moving content (`<marquee>`, tickers and other animations that run longer than five seconds) is skipped: it clips by design and [`visual/motion-without-pause`](motion-without-pause.md) reports it. Text overflowing a box with `overflow: visible` isn't clipping; when it runs into other text, [`visual/text-overlap`](text-overlap.md) reports it.

## How to fix

Let boxes grow with their text:

```css
/* Before */
.button {
  width: 24vw;
  height: 40px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
/* After */
.button {
  min-width: 24vw;
  max-width: 100%;
  min-height: 40px;
}
```

Use `min-height`/`min-width` instead of fixed sizes, and size fixed boxes in `em`/`rem` so they follow the text.

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized without assistive technology up to 200 percent without loss of content or functionality.

## Examples

- Barrier, cut off mid-text (`violation`): [`fixtures/site/visual/text-resize-clipped-card.html`](../../../fixtures/site/visual/text-resize-clipped-card.html) (card description in a fixed-height box)
- Barrier, clean truncation (`needs-review`): [`fixtures/site/visual/text-resize-clipped.html`](../../../fixtures/site/visual/text-resize-clipped.html) (button label shortened with an ellipsis at the 200% zoom layout)
- Barrier, clipping only at narrow widths (`violation`): [`fixtures/site/visual/text-resize-clipped-breakpoint.html`](../../../fixtures/site/visual/text-resize-clipped-breakpoint.html) (a media query fixes the note's height)
- Barrier, clipping only at 512px (`violation`): [`fixtures/site/visual/text-resize-clipped-narrow.html`](../../../fixtures/site/visual/text-resize-clipped-narrow.html) (a strip that holds two rows)
- Correct patterns: [`fixtures/site/visual/text-resize-clipped-ok.html`](../../../fixtures/site/visual/text-resize-clipped-ok.html), [`text-resize-clipped-breakpoint-ok.html`](../../../fixtures/site/visual/text-resize-clipped-breakpoint-ok.html), [`text-resize-clipped-narrow-ok.html`](../../../fixtures/site/visual/text-resize-clipped-narrow-ok.html)

Text that doesn't grow at all when zoomed is reported by [`visual/text-not-resizable`](text-not-resizable.md); form controls that keep their size when the text size is raised, by [`visual/control-text-not-resized`](control-text-not-resized.md).
