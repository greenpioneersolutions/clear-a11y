---
id: visual/text-not-resizable
title: Text that doesn't grow when zoomed
engine: engine-visual
wcag: [1.4.4]
tier: violation
---

# Text that doesn't grow when zoomed

**Rule:** `visual/text-not-resizable` · **WCAG:** 1.4.4 · **Tier:** `violation` (doesn't grow) / `needs-review` (grows, but not to 200%) · **Engine:** `engine-visual`

## What it catches

Text that stays the same size on screen when people zoom in or raise the browser's text size. The usual cause is a font size in viewport units only (`font-size: 2vw`): browser zoom gives the page fewer CSS pixels, so `vw` text gets smaller in CSS pixels at the same rate as the zoom enlarges it, and it ends up the same size. A larger default text size doesn't touch it either. This is WCAG failure [F94](https://www.w3.org/WAI/WCAG22/Techniques/failures/F94).

## Who it affects

People with low vision who zoom the page or set a larger default text size. The text they most need to read, often a banner or a heading, doesn't get any bigger.

## How it's measured

The engine reads the computed `font-size` of every element with visible text of its own, and of text-based form controls, at the scan viewport. It measures them again:

1. **In the 200% zoom layout**: half the viewport (640 × 400 from 1280 × 800). On screen the text is the CSS size times 2.
2. **In the 512 × 320 layout** (200% zoom of a 1024 × 640 window; from a 1280 px viewport that is 250% zoom). On screen the text is the CSS size times 2.5.
3. **With the browser's default text size doubled**, through Chromium's own font size setting (CDP `Page.setFontSizes`). Text in `rem`, `em`, `%` or keywords grows; text in `px`, `pt` or viewport units doesn't.

The growth with each method is the on-screen size divided by the size before. F94's test passes text that reaches 200% with any method, so the engine takes the best one:

- **`violation`**: under 120% with every method, measured in both zoom layouts. Zooming further won't help either. That is text sized with the viewport.
- **`needs-review`**: it grows, but no method got it to 200%. Typical causes are a smaller font size at a narrow breakpoint, set in `px`, or fluid type with a small `rem` part. The engine asks whether people can still make it twice as large, for example by zooming further.

Text that reaches 200% with any method passes. Only viewports at least 1024 px wide get the zoom layouts; the 512 px layout is skipped when the viewport is exactly 1024 px wide, so those findings stay `needs-review`. When a parent and its children are reported for the same size, only the parent is. At most 10 findings per page.

**Limits.** The zoom layouts change the viewport only, not `devicePixelRatio`, so pages that read the pixel ratio aren't zoomed exactly the way a browser does. When the text-size setting can't be changed (no Chromium DevTools protocol), the engine judges by the two zoom layouts alone. Elements the page hides in a narrow layout are skipped.

## How to fix

Size text in `rem` or `em`. In fluid type (`calc()` or `clamp()` with `vw`), the viewport part shrinks as people zoom in, so keep it small and check that the text still doubles at 200% zoom:

```css
/* Before */
.banner {
  font-size: 2vw;
}
/* After */
.banner {
  font-size: 1.6rem;
}
```

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized without assistive technology up to 200 percent without loss of content or functionality. Failure [F94](https://www.w3.org/WAI/WCAG22/Techniques/failures/F94): incorrectly using viewport units to resize text.

## Examples

- Barrier: [`fixtures/site/visual/text-not-resizable.html`](../../../fixtures/site/visual/text-not-resizable.html) (sale banner in `2vw`)
- Correct pattern: [`fixtures/site/visual/text-not-resizable-ok.html`](../../../fixtures/site/visual/text-not-resizable-ok.html)
