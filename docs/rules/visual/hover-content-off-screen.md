---
id: visual/hover-content-off-screen
title: Hover content opens partly off screen when the page is zoomed
engine: engine-visual
wcag: [1.4.13]
tier: likely
---

# Hover content opens partly off screen when the page is zoomed

**Rule:** `visual/hover-content-off-screen` · **WCAG:** 1.4.13 · **Tier:** `likely` (`violation` when moving the pointer onto the content closes it) · **Engine:** `engine-visual`

## What it catches

A tooltip, popover or fly-out menu that opens on hover or focus and, once the page is zoomed, runs past the left or right edge of the screen or is wider than the screen. It often looks fine at full size: the barrier is a fixed width (`width: 22rem`) or a placement that always opens to one side, which stop fitting when the page has less room.

## Who it affects

People who zoom in or use a screen magnifier, the people [SC 1.4.13](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) mainly protects. At 200% or 400% zoom the page has half or a quarter of the room, and the part of the tooltip past the edge can't be read. Scrolling sideways to it moves the trigger out from under the pointer, which usually closes the tooltip.

## How it's measured

It reuses the triggers the other hover rules test (see [`visual/hover-content-not-dismissible`](hover-content-not-dismissible.md)): only triggers whose content showed at full size, within the same `maxHoverTriggers` cap. After the full-size checks, the engine opens each one's content again in up to three layouts:

- **200% zoom** of the scan window (640 × 400 CSS px from 1280 × 800), with the device pixel ratio doubled, the way [`visual/text-resize-clipped`](text-resize-clipped.md) lays out its first zoom layout. Scan viewports under 1024 px wide skip it.
- **320 × 256 CSS px**, the viewport [`visual/reflow-horizontal-scroll`](reflow-horizontal-scroll.md) uses (400% zoom).
- **200% zoom of a 1024 × 640 window** (512 × 320 CSS px), the second layout text resize checks. A tooltip placed for wide screens can stop fitting here and still fit at 320 px, where the page's phone styles take over. This layout comes last and only opens content that fit in the other two (content cut off there is already reported), so a short time budget drops it first. Scan viewports no wider than 1024 px skip it.

In each layout the content opens on hover, or on focus when hover shows nothing, with the page's timers on the same controlled clock. The engine then measures the content's ink: the line boxes of its visible text and the boxes of its images, SVG and controls (text hidden for screen readers only doesn't count, and a box that scrolls its own content counts as its box). If at least 8 CSS px of it lies past the left or right edge of the viewport, the content is reported. Only the direction lines run in counts: content below the fold can be scrolled to, since the page scrolls down. In a vertical writing mode the top and bottom edges count instead.

Content opened by hover then gets the pointer-path check from [`visual/hover-content-not-hoverable`](hover-content-not-hoverable.md) in the same layout, aimed at the part of the content that is on screen. When that path stays inside the trigger and the content and the content still closes (failure F95), the rest can't be brought into view while it is open, and the finding is a `violation`. Otherwise it is `likely`: some people can still reach the rest, for example by keyboard.

A layout where the page itself scrolls sideways is skipped: the reflow rules report that page, and this rule's result for it is marked incomplete. When the time budget runs out first, the page view is reported as cut short (ADR 0026). The viewport is put back afterwards.

The finding's evidence names the layout (`layout`, and `window` for the zoom layouts), the content, how many CSS px are off screen on each side (`offScreenBefore`, `offScreenAfter`, `offScreenPx`), the content's and the viewport's size (`contentPx`, `viewportPx`, `largerThanViewport`) and every layout where it was cut (`layoutsCut`). With screenshots on, it has a crop of the trigger with its content shown in that layout.

## How to fix

Let the popup fit the screen it opens on. Tie its width to the viewport instead of fixing it, let its text wrap, and open it toward the side with room:

```css
.tooltip {
  position: absolute;
  top: 100%;
  right: 0; /* opens toward the left, under the button at the end of the row */
  width: max-content;
  max-width: min(22rem, calc(100vw - 2rem));
}
```

Positioning libraries such as Floating UI do this with their `flip`, `shift` and `size` options. Keep the trigger and the popup in one hover area, so the pointer can move onto it (see [`visual/hover-content-not-hoverable`](hover-content-not-hoverable.md)).

## WCAG

[SC 1.4.13 Content on Hover or Focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) (AA). The Understanding document explains that the criterion exists mainly for people who enlarge content, who often need to move the pointer or scroll to read additional content. Content that opens past the edge of a zoomed screen can't be read without that.

## Examples

- Barrier: [`fixtures/site/visual/hover-content-off-screen.html`](../../../fixtures/site/visual/hover-content-off-screen.html) (a tooltip 22rem wide that always opens to the right of its button)
- Barrier: [`fixtures/site/visual/hover-content-off-screen-mid-width.html`](../../../fixtures/site/visual/hover-content-off-screen-mid-width.html) (a help tooltip 28rem wide, placed for wide screens, with a phone layout below 400 px: it runs off the screen only at 512 CSS px)
- Correct pattern: [`fixtures/site/visual/hover-content-off-screen-ok.html`](../../../fixtures/site/visual/hover-content-off-screen-ok.html) (the tooltip ends at its row's edge and is never wider than the row)
