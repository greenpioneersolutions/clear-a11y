---
id: visual/text-overlap
title: Text overlaps after resize or reflow
engine: engine-visual
wcag: [1.4.4, 1.4.10]
tier: likely
---

# Text overlaps after resize or reflow

**Rule:** `visual/text-overlap` · **WCAG:** 1.4.4, 1.4.10 · **Tier:** `likely` · **Engine:** `engine-visual`

## What it catches

After text is enlarged to 200%, or the viewport is narrowed to 320 CSS px, text runs into other text or into a control. Classic cause: a heading with a fixed height and a pixel line height. Its enlarged letters spill out of the box and over the paragraph below.

Overlap caused by resizing is reported against SC 1.4.4; overlap caused by the 320px layout against SC 1.4.10.

## Who it affects

People who zoom in or enlarge text. Overlapping words can't be read, and text over a control can hide it or make people click the wrong thing.

## How it's measured

For every element with its own text, the engine collects the line boxes of its text nodes (`Range.getClientRects()`), clipped to the nearest scrolling or clipping container. Interactive controls are collected as boxes. It does this for the baseline layout and again at the 200% zoom layout, with text-only resize, and at 320 × 256 CSS px.

Text-only resize doubles the browser's default text size (CDP `Page.setFontSizes`), or forces every font size to double when the page's text doesn't follow that setting. Forced sizes double a line height set in `px` too (`font: 12px/12px` becomes `24px/24px`), as zoom and Firefox's text-only zoom do: no browser puts doubled letters on the old lines, so that overlap is never reported; the evidence names the method (`method`), and findings from a zoom layout name it (`layout`, `window`). Resize findings carry a crop taken with the change and, with time left, a crop from before it (`evidence.data.beforeScreenshot`). Findings at 320 × 256 CSS px carry a crop taken at that width, where the overlap shows.

A pair is reported when the boxes overlap after the change but did not before: by more than 2px across, and by more than 2px and more than a quarter of the shorter box down. A text line box is the font's whole height, a little taller than its letters, so with a tight line height the boxes of stacked lines touch above the letters of the lower line; that band doesn't count. Text running into text beside it overlaps along the whole line and is still reported. An element is never compared with its own ancestors or descendants, two controls are never compared, and `position: fixed`/`sticky` elements are skipped (they overlap scrolling content by design). An open popup is never compared with the page under it, because it is meant to cover it: an absolutely or fixed positioned listbox, menu, dialog, alert dialog, tooltip, tree or grid, an open popover, or the element an expanded control opens (`aria-expanded="true"` with `aria-controls`). Text inside one popup is still compared with the rest of that popup. Elements created during the change aren't compared.

**Limits.** Text inside `svg`, canvas or images isn't measured. Overlap that existed before the change is not reported.

## How to fix

Let boxes that hold text grow, and use unitless line heights:

```css
/* Before */
h2 {
  height: 24px;
  line-height: 24px;
}
/* After */
h2 {
  line-height: 1.2;
}
```

Avoid absolute positioning for boxes that hold text next to other content.

## WCAG

- [SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA)
- [SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA)

## Examples

- Barrier: [`fixtures/site/visual/text-overlap.html`](../../../fixtures/site/visual/text-overlap.html)
- Correct pattern: [`fixtures/site/visual/text-overlap-ok.html`](../../../fixtures/site/visual/text-overlap-ok.html)
- Correct pattern with `px` fonts and line heights as tight as the text, in a price table: [`fixtures/site/visual/text-overlap-line-height-ok.html`](../../../fixtures/site/visual/text-overlap-line-height-ok.html)
- Correct pattern with an open listbox over the list under it: [`fixtures/site/states/context-change-on-input-custom-ok.html`](../../../fixtures/site/states/context-change-on-input-custom-ok.html) (open the region combobox)
