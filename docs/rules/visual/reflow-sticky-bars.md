---
id: visual/reflow-sticky-bars
title: Fixed or sticky bars cover most of the screen at 320 × 256 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: needs-review
---

# Fixed or sticky bars cover most of the screen at 320 × 256 CSS px

**Rule:** `visual/reflow-sticky-bars` · **WCAG:** 1.4.10 · **Tier:** `needs-review` · **Engine:** `engine-visual`

## What it catches

Headers, footers and banners with `position: fixed` or `position: sticky` stay on screen while the page scrolls. At 320 × 256 CSS px (a 1280 × 1024 screen at 400% zoom) a header that takes a fifth of a desktop screen can take half of the zoomed one. When the bars together cover more than half of the height, the page is read through a thin strip.

WCAG sets no limit for this, so the rule asks a person:

> At 320 × 256 CSS px, fixed or sticky bars cover more than half of the screen while the page scrolls. Can people still read and use the page comfortably, for example because the bars scroll away, collapse or can be closed?

## Who it affects

People with low vision who zoom in. Each scroll moves only a few lines into view, it's easy to lose your place, and focused links can end up under the bars.

## How it's measured

The check runs once per page, in the page's own state. At 320 × 256 CSS px the engine scrolls halfway down the page (where sticky headers are stuck) and takes every visible, outermost fixed or sticky element. A **bar** is one that:

- spans at least half the viewport's width,
- is less than 90% of its height (a full-screen layer is a dialog, a menu or the page's own scrolling frame, not a bar),
- touches the top or bottom tenth of the screen, or is stacked against a bar that does (an "On this page" strip under a header).

Dialogs (`dialog`, `role="dialog" | "alertdialog"`, `aria-modal="true"`), open popovers and elements sticky to a scrolling box inside the page are not bars. Overlapping bars are counted once. When the bars cover more than 50% of the 256px height, the engine asks. The evidence lists each bar with its position, the covered pixels and share, and a screenshot crop of the tallest bar.

A docs-style layout with a 56px header and a 48px "On this page" bar covers 104px (41%) and is not reported.

**Pages in vertical lines.** A page written in vertical lines (`writing-mode: vertical-rl | vertical-lr` on the body) scrolls sideways, so the same measure is taken across the width: the engine scrolls halfway along the page, and bars pinned to the left or right edge that together cover more than half of the 320px width are asked about, with the question worded for the width.

**Limits.** Bars opened by the user (a help panel, a menu) are not measured, because the check only runs in the page's own state; [`keyboard/focus-obscured`](../keyboard/focus-obscured.md) (SC 2.4.11) checks whether they hide the focused element. The 50% threshold is a choice, not a WCAG rule.

## How to fix

Let bars scroll away, or make them smaller, when the screen is small:

```css
@media (max-width: 40rem), (max-height: 30rem) {
  .site-header {
    position: static;
  }
}
```

Collapse tall headers into a single row with a menu button, and make banners such as cookie notices dismissible.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality at a width equivalent to 320 CSS px. WCAG sets no limit on how much of the screen fixed content may cover, which is why this rule only asks.

## Examples

- Barrier: [`fixtures/site/visual/reflow-sticky-bars.html`](../../../fixtures/site/visual/reflow-sticky-bars.html) (a tall sticky header and a fixed offer bar: 73% of the height)
- Correct pattern: [`fixtures/site/visual/reflow-sticky-bars-ok.html`](../../../fixtures/site/visual/reflow-sticky-bars-ok.html) (one slim sticky header)
