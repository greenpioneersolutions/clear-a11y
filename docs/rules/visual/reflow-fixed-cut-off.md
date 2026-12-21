---
id: visual/reflow-fixed-cut-off
title: Fixed content cut off at 320 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: violation
---

# Fixed content cut off at 320 CSS px

**Rule:** `visual/reflow-fixed-cut-off` · **WCAG:** 1.4.10 · **Tier:** `violation` · **Engine:** `engine-visual`

## What it catches

A `position: fixed` element (a cookie banner, a toolbar, a chat panel, a dialog) is wider than a 320 CSS px viewport, and its text or controls run past the left or right edge. Fixed content doesn't move when the page scrolls, so that part can never be brought into view. Because fixed elements don't widen the page, [`visual/reflow-horizontal-scroll`](reflow-horizontal-scroll.md) doesn't see them.

## Who it affects

People with low vision who zoom to 400%, and people on small screens. They can't read the cut-off text, and they can't press the cut-off buttons; with a cookie banner that can mean they can't dismiss it at all.

## How it's measured

At 320 × 256 CSS px the engine takes every visible, outermost `position: fixed` element (in the top document and open shadow roots), and measures the text lines and controls inside it, each cut by the boxes around it that clip their overflow (so only what is painted counts). It reports the fixed element when:

- a line of text runs more than 2px past the left or right edge, or
- a control has at least half its width past an edge, or
- text or a control lies wholly past an edge while still inside the fixed element's own box.

Not reported: fixed elements that scroll themselves (`overflow-x: auto | scroll`, and items inside such a box), a fixed element entirely off screen (an off-canvas drawer waiting to slide in), text moved far outside its own box on purpose (`text-indent: -9999px`), content inside `aria-hidden="true"`, and tickers (`<marquee>` or animations longer than five seconds, reported by [`visual/motion-without-pause`](motion-without-pause.md)). The check runs in every state the runner gives the engine, so open dialogs are measured too.

Evidence: the fixed element's position and width, the cut-off items with how many pixels of each are past the edge, and a screenshot crop.

**Limits.** Only width is checked here. Content that runs off the top or bottom of a fixed element with no way to scroll it (a dialog taller than 256px) is reported by [`visual/reflow-fixed-too-tall`](reflow-fixed-too-tall.md).

## How to fix

Size fixed elements to the viewport instead of giving them a fixed width, and let their content wrap:

```css
/* Before */
.cookie-banner {
  position: fixed;
  left: 0;
  bottom: 0;
  width: 600px;
}
/* After */
.cookie-banner {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  max-width: 600px;
}
.cookie-banner .actions {
  display: flex;
  flex-wrap: wrap;
}
```

For a centered panel, `width: min(400px, calc(100% - 2rem))` keeps it inside the screen. If the content can be long, let the fixed element scroll (`overflow: auto` with a `max-height`).

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality, and without scrolling in two dimensions, at a width equivalent to 320 CSS px.

## Examples

- Barrier: [`fixtures/site/visual/reflow-fixed-cut-off.html`](../../../fixtures/site/visual/reflow-fixed-cut-off.html) (a 600px cookie banner fixed to the bottom)
- Correct pattern: [`fixtures/site/visual/reflow-fixed-cut-off-ok.html`](../../../fixtures/site/visual/reflow-fixed-cut-off-ok.html) (pinned to both sides, buttons wrap)
