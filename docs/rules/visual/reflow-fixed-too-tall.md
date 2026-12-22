---
id: visual/reflow-fixed-too-tall
title: Fixed content taller than a 256 CSS px screen
engine: engine-visual
wcag: [1.4.10]
tier: violation
---

# Fixed content taller than a 256 CSS px screen

**Rule:** `visual/reflow-fixed-too-tall` · **WCAG:** 1.4.10 · **Tier:** `violation` (content out of reach) / `needs-review` (content that may scroll into view) · **Engine:** `engine-visual`

## What it catches

A `position: fixed` element (a dialog, a cookie notice, a drawer, a chat panel) is taller than a screen 256 CSS px high, and its text or controls run past the top or bottom edge. Fixed content doesn't move when the page scrolls, so if the element doesn't scroll itself, that part can never be brought into view. A 1280 × 1024 screen zoomed to 400% is 320 × 256 CSS px, so this is what people who zoom in see. A notice fixed to the bottom grows upwards and loses its heading; a centered dialog loses its title and its buttons.

[`visual/reflow-fixed-cut-off`](reflow-fixed-cut-off.md) checks the same kind of element across the width.

## Who it affects

People with low vision who zoom to 400%, and people on small or landscape phone screens. They can't read the cut-off text or press the cut-off buttons; with a cookie notice or a modal dialog that can mean they can't close it and can't use the page at all.

## How it's measured

At 320 × 256 CSS px the engine takes every visible, outermost `position: fixed` element (in the top document and open shadow roots), and measures the text lines and controls inside it, each cut by the boxes around it that clip their overflow (so only what is painted counts). Boxes that scroll vertically (`overflow-y: auto | scroll` with more content than room) are measured separately: their content can be scrolled into view, so the engine checks the edges their content shows between (the box less its border and padding).

- **`violation`**: a line of text runs more than 2px past the top or bottom edge, a control has at least half its height past an edge, or text or a control lies wholly past an edge while still inside the fixed element's box. Nothing scrolls it into view, and the same element fits the page's own viewport, so the short screen is what cuts it off.
- **`needs-review`**: a box that scrolls runs more than 8px past the edge, so its first or last lines may never come into view; or the element is cut off at the page's own viewport too (a sheet that peeks in from the bottom on purpose, for example). The engine asks whether people can still read and use all of its content.

Not reported: a fixed element entirely off screen (a drawer or sheet waiting to slide in), items past the left or right edge (`visual/reflow-fixed-cut-off`), text moved far outside its own box on purpose, content inside `aria-hidden="true"`, and tickers. Text cut off by a box with a fixed height and `overflow: hidden` is clipped, not out of reach; [`visual/reflow-clipped`](reflow-clipped.md) reports it. The check runs in every state the runner gives the engine, so dialogs the runner opens are measured too.

Evidence: the fixed element's top and height, the cut-off items with how many pixels of each are past the edge, any scrolling boxes that run past it, and a screenshot crop.

**Limits.** Only the page's states that the runner opens are measured. A fixed element that only some scripts move into view (a toast that slides up later) is measured where it is when the engine looks.

## How to fix

Keep fixed elements inside the screen and let them scroll:

```css
/* Before */
.cookie-notice {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
}
/* After */
.cookie-notice {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  max-height: 100%;
  overflow-y: auto;
}
```

For a centered dialog, `max-height: calc(100dvh - 2rem); overflow-y: auto;` keeps it on screen. A native `<dialog>` opened with `showModal()` does this by default unless your styles override it. Another option is to stop fixing the element on short screens with a media query such as `@media (max-height: 400px)`.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality at a width equivalent to 320 CSS px, and at a height equivalent to 256 CSS px for content that scrolls horizontally. A fixed element out of reach at 320 × 256 is content lost.

## Examples

- Barrier: [`fixtures/site/visual/reflow-fixed-too-tall.html`](../../../fixtures/site/visual/reflow-fixed-too-tall.html) (a cookie notice fixed to the bottom, 321px tall at 320 px wide)
- Correct pattern: [`fixtures/site/visual/reflow-fixed-too-tall-ok.html`](../../../fixtures/site/visual/reflow-fixed-too-tall-ok.html) (`max-height: 100%` and `overflow-y: auto`)
