---
id: visual/reflow-clipped
title: Text clipped at 320 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: violation
---

# Text clipped at 320 CSS px

**Rule:** `visual/reflow-clipped` · **WCAG:** 1.4.10 · **Tier:** `violation` (cut off mid-text) / `needs-review` (clean truncation) · **Engine:** `engine-visual`

## What it catches

At a viewport 320 CSS px wide, text is cut off because its box has a fixed size and `overflow: hidden` (or `clip`). Text wraps onto more lines at narrow widths, and a box with a fixed height can't hold them. Often the fixed height comes from a media query for small screens, so the page looks fine on a desktop. 320 CSS px is what a 1280px-wide screen shows at 400% zoom.

## Who it affects

People with low vision who zoom to 400%, and people on small phones. The words past the edge of the box are gone for them; nothing on screen says there is more.

## How it's measured

The engine measures every element that clips its content and contains visible text (`scrollWidth`/`scrollHeight` against `clientWidth`/`clientHeight`) in the page's own layout, then again at 320 × 256 CSS px. An element is reported when it hides more than 2px more content at 320 px. A box that only starts clipping at 320 px (a fixed height and `overflow: hidden` from a narrow-screen media query) counts too: the engine records which elements showed text before resizing and treats such a box as hiding nothing before. Its evidence says `before: "not clipping"`. Boxes in open shadow roots and same-origin frames are measured too.

- **Cut off mid-text** (`violation`): the box is taller than one line, or the text doesn't end in an ellipsis.
- **Clean truncation** (`needs-review`): a single line that can't wrap (`white-space: nowrap`) and ends in an ellipsis, or a box no taller than one line. W3C ACT rule [59br37](https://www.w3.org/WAI/standards-guidelines/act/rules/59br37/) passes these, but the rest of the text is still lost unless it is available another way, which CSS can't show. The engine asks: "Can people still get the full text another way?"

**The CSS behind it.** For text cut off mid-line, the engine reads the winning declarations at 320 px (CDP `CSS.getMatchedStylesForNode`), so a fixed size from a narrow-screen media query is found too. The finding names the `height`, `max-height`, `width` or `white-space` that fixes the box's size and the `overflow` that hides the rest, with each rule's selector and its file and line (`evidence.data.cause`), and its fix says what to change: `min-height` instead of `height`, `max-width: 100%` instead of a fixed width, or letting the text wrap.

**Reported once.** A box that is already cut off at a 200% zoom layout is reported by [`visual/text-resize-clipped`](text-resize-clipped.md) (SC 1.4.4). The cause and the fix are the same, so this rule doesn't report it a second time: that finding cites 1.4.10 too.

**Limits.** Moving content (`<marquee>`, tickers and other animations that run longer than five seconds) is skipped: it clips by design and [`visual/motion-without-pause`](motion-without-pause.md) reports it. Text overflowing a box with `overflow: visible` isn't clipping; when it runs into other text, [`visual/text-overlap`](text-overlap.md) reports it. Elements the page creates or replaces at 320 px can't be compared and are ignored.

## How to fix

Let boxes grow with their text at every width, including the styles your media queries add:

```css
/* Before */
@media (max-width: 400px) {
  .policy {
    height: 4.5em;
    overflow: hidden;
  }
}
/* After */
@media (max-width: 400px) {
  .policy {
    min-height: 4.5em;
  }
}
```

Use `min-height` instead of `height` and `max-width: 100%` instead of fixed widths. If the text must be shortened, offer the full text another way, such as a "Read more" control that expands it.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality, and without scrolling in two dimensions, at a width equivalent to 320 CSS px.

## Examples

- Barrier: [`fixtures/site/visual/reflow-clipped.html`](../../../fixtures/site/visual/reflow-clipped.html) (a small-screen style fixes the policy's height)
- Correct pattern: [`fixtures/site/visual/reflow-clipped-ok.html`](../../../fixtures/site/visual/reflow-clipped-ok.html) (a minimum height instead)
