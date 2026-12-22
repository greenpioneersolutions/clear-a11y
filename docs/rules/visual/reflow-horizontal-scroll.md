---
id: visual/reflow-horizontal-scroll
title: Content scrolls horizontally at 320 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: violation
---

# Content scrolls horizontally at 320 CSS px

**Rule:** `visual/reflow-horizontal-scroll` · **WCAG:** 1.4.10 · **Tier:** `violation` · **Engine:** `engine-visual`

## What it catches

At a viewport 320 CSS px wide, the page scrolls sideways because some element is wider than the viewport: a fixed-width layout box, a row of columns that never stacks, a form grid that can't shrink. 320 CSS px is what a 1280px-wide screen shows at 400% zoom, so this is what people who zoom in actually see.

## Who it affects

People with low vision who zoom to 400%, and people on small screens. With horizontal scrolling they have to scroll back and forth for every line of text, which makes reading slow and easy to lose track of.

## How it's measured

1. The engine resizes the viewport to 320 × 256 CSS px (`VIEWPORTS.reflow`).
2. If the document's `scrollWidth` is more than 1px wider than its `clientWidth`, the page scrolls horizontally.
3. It reports the **root causes**: visible elements whose right edge passes the viewport while their parent's does not. Elements inside a container that already scrolls or clips horizontally are skipped (that container is judged by [`visual/reflow-two-dimensional`](reflow-two-dimensional.md)), and so are `position: fixed` elements ([`visual/reflow-fixed-cut-off`](reflow-fixed-cut-off.md) checks those). The search walks into open shadow roots, so a wide element inside a web component is named (`#promo >>> #wide-strip`) instead of its host, and is found even when the host itself fits.
4. Culprits that are, or sit inside, content SC 1.4.10 exempts (data tables, `pre`/`code`, `role="grid"`, toolbars, math) are not reported. Image-like culprits (images, SVG, canvas, video, maps) become a `needs-review` question instead, because only a person can tell whether a picture needs two dimensions.

Evidence: the document and element widths, the element's computed `width` and `min-width`, the CSS behind it when the engine can name it (`evidence.data.cause`: property, value, the rule's selector and its file and line, read with CDP `CSS.getMatchedStylesForNode`), and a screenshot crop taken at 320px. The original viewport is restored afterwards.

**Fix written for the cause.** The finding's fix names what makes the element too wide, most specific first (`evidence.data.causeKind`):

- `media`: an image, video or canvas without `max-width: 100%` ([WCAG technique C37](https://www.w3.org/WAI/WCAG22/Techniques/css/C37));
- `fixed-width`: a `width` or `min-width` in px, em or rem (no percentage), with [C38](https://www.w3.org/WAI/WCAG22/Techniques/css/C38) for form fields and labels;
- `nowrap`: text that can't wrap (`white-space: nowrap`);
- `flex-row`: a flex row that doesn't wrap, on the element or its parent ([C31](https://www.w3.org/WAI/WCAG22/Techniques/css/C31));
- `grid-columns`: grid columns on the parent that don't stack ([C32](https://www.w3.org/WAI/WCAG22/Techniques/css/C32)).

When none of these explains the width (a long word, or a size that comes from the layout), the rule's general fix is kept.

**Limits.** Only the page's current state is checked (the runner gives the engine each discovered state). Vertical scrolling is never flagged: SC 1.4.10 only measures width for vertically scrolling content. Pages written in vertical lines (`writing-mode: vertical-rl | vertical-lr` on the body) scroll sideways by design and are checked against the 256 px height by [`visual/reflow-vertical-text`](reflow-vertical-text.md) instead; so is a block of vertical text that widens a horizontal page. Same-origin frames scroll their own content and are not searched; closed shadow roots can't be.

## How to fix

Let the layout shrink with the viewport:

```css
/* Before */
.layout {
  width: 960px;
}
/* After */
.layout {
  max-width: 960px;
}
img,
video {
  max-width: 100%;
  height: auto;
}
.grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
}
```

For grids and flex rows, `min-width: 0` on items lets them shrink below the default width of form controls.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality, and without scrolling in two dimensions, at a width equivalent to 320 CSS px. Exception: parts of the content that require two-dimensional layout.

## Examples

- Barrier: [`fixtures/site/visual/reflow-horizontal-scroll.html`](../../../fixtures/site/visual/reflow-horizontal-scroll.html) (fixed 960px layout box), [`fixtures/site/visual/reflow.html`](../../../fixtures/site/visual/reflow.html)
- Barrier inside a web component: [`fixtures/site/visual/reflow-horizontal-scroll-shadow.html`](../../../fixtures/site/visual/reflow-horizontal-scroll-shadow.html) (a 720px promotion in a shadow root)
- Correct patterns: [`fixtures/site/visual/reflow-horizontal-scroll-ok.html`](../../../fixtures/site/visual/reflow-horizontal-scroll-ok.html), [`reflow-horizontal-scroll-shadow-ok.html`](../../../fixtures/site/visual/reflow-horizontal-scroll-shadow-ok.html)

Other 1.4.10 checks at the same width: [`visual/reflow-clipped`](reflow-clipped.md) (text cut off), [`visual/reflow-content-lost`](reflow-content-lost.md) (links and controls that disappear), [`visual/reflow-fixed-cut-off`](reflow-fixed-cut-off.md) (fixed content past the edge) and [`visual/reflow-sticky-bars`](reflow-sticky-bars.md) (bars that cover the screen).
