---
id: visual/reflow-vertical-text
title: Vertical text scrolls in two directions at 320 × 256 CSS px
engine: engine-visual
wcag: [1.4.10]
tier: violation
---

# Vertical text scrolls in two directions at 320 × 256 CSS px

**Rule:** `visual/reflow-vertical-text` · **WCAG:** 1.4.10 · **Tier:** `violation` (a vertical page) / `needs-review` (a block of vertical text in a horizontal page) · **Engine:** `engine-visual`

## What it catches

Text written in vertical lines (`writing-mode: vertical-rl` or `vertical-lr`, as Japanese, Chinese and Mongolian often are) reads by scrolling sideways. SC 1.4.10 sets its bar at a height of 256 CSS px instead of a width of 320: the lines have to wrap at the bottom of the screen, so people scroll in one direction only. This rule reports:

- **A page in vertical lines that scrolls down** (`violation`): at 320 × 256 CSS px the page scrolls down as well as sideways, because an element is taller than the screen, such as a box whose lines have a fixed length (`height` or `inline-size` in px or em).
- **A block of vertical text that widens a horizontal page** (`needs-review`): at 320 CSS px wide the block is wider than the screen, so the page scrolls sideways for the block and down for everything else. Each part may still read in one direction, so a person decides.

On a vertical page, sideways scrolling is the reading direction and is not reported, so [`visual/reflow-horizontal-scroll`](reflow-horizontal-scroll.md) doesn't check it.

## Who it affects

People with low vision who zoom to 400%. On a vertical page that also scrolls down, they have to scroll down and back up for every line, and sideways from line to line, which makes reading slow and easy to lose track of.

## How it's measured

1. At 320 × 256 CSS px the engine reads the page's writing mode from `<body>` (in HTML the body's writing mode is the page's, CSS Writing Modes section 8).
2. **Vertical page.** If the document's `scrollHeight` is more than 1px taller than its `clientHeight`, it reports the root causes: visible elements whose bottom edge passes the screen while their parent's doesn't, outside any box that already scrolls or clips vertically, and not `position: fixed`. Data tables, code and other content SC 1.4.10 exempts are skipped; images, video and other media become a `needs-review` question from [`visual/reflow-two-dimensional`](reflow-two-dimensional.md).
3. **Horizontal page.** A root cause of sideways scrolling whose own writing mode is vertical is reported here as `needs-review`, not as a `violation` of `visual/reflow-horizontal-scroll`. A region of vertical text that scrolls sideways inside itself and is no taller than the screen is read in one direction, so `visual/reflow-two-dimensional` doesn't ask about it.

Evidence: the writing mode, the document and element heights (or widths, for a block), and a screenshot crop taken at 320 × 256.

**Limits.** On vertical pages, regions that scroll inside themselves are not asked about, and the fix text is the rule's general advice rather than the CSS behind the element. `writing-mode: sideways-*` is treated as vertical.

## How to fix

Let vertical lines wrap at the bottom of the screen. Logical properties follow the writing mode, so `inline-size` is the length of a vertical line:

```css
/* Before */
html {
  writing-mode: vertical-rl;
}
.notice {
  inline-size: 30em;
}
/* After */
.notice {
  max-inline-size: 30em;
}
```

For a block of vertical text in a horizontal page, keep it inside the screen and let it scroll sideways in its own region (`max-width: 100%; overflow-x: auto;`, with `role="region"`, a name and `tabindex="0"` so keyboard users can scroll it), or show it in horizontal lines on narrow screens.

## WCAG

[SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) (AA): content can be presented without loss of information or functionality, and without scrolling in two dimensions, for horizontal scrolling content at a height equivalent to 256 CSS px. The Understanding document names vertical writing as the case for the 256 px height.

## Examples

- Barrier: [`fixtures/site/visual/reflow-vertical-text.html`](../../../fixtures/site/visual/reflow-vertical-text.html) (a vertical page with a 30em notice box, and a masthead fixed over more than half the width)
- Correct pattern: [`fixtures/site/visual/reflow-vertical-text-ok.html`](../../../fixtures/site/visual/reflow-vertical-text-ok.html) (`max-inline-size`, and a masthead that scrolls with the page)
- Barrier (needs review): [`fixtures/site/visual/reflow-vertical-text-block.html`](../../../fixtures/site/visual/reflow-vertical-text-block.html) (a 560px block of vertical haiku in an English page)
- Correct pattern: [`fixtures/site/visual/reflow-vertical-text-block-ok.html`](../../../fixtures/site/visual/reflow-vertical-text-block-ok.html) (the block scrolls in its own region)
