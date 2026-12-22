---
id: visual/text-spacing-control-lost
title: Control lost under text-spacing overrides
engine: engine-visual
wcag: [1.4.12]
tier: violation
---

# Control lost under text-spacing overrides

**Rule:** `visual/text-spacing-control-lost` · **WCAG:** 1.4.12 · **Tier:** `violation` (the control can't be clicked anywhere) / `likely` (partly covered, or hidden by a box that already hid content) · **Engine:** `engine-visual`

## What it catches

SC 1.4.12 asks that no content **or functionality** is lost when people set line height to 1.5, spacing after paragraphs to 2 times the font size, letter spacing to 0.12 times and word spacing to 0.16 times the font size. [`visual/text-spacing-clipped`](text-spacing-clipped.md) looks for lost text. This rule looks for lost function: a link, button or form field that could be clicked before the spacing and can't be clicked with it.

Two layouts cause it:

- **Pushed out of a clipping box.** A box with a fixed height and `overflow: hidden` holds some text and a button. With the spacing the text grows, the button moves down past the box's edge, and it disappears.
- **Covered by content that grows.** A note is positioned over a banner (`position: absolute`), and a link is placed at a fixed distance below it, worked out for the note's tight line height. With a line height of 1.5 the note grows over the link, and clicks land on the note.

Tiers:

- `violation`: no point tested on the control lands on it any more, and at least half of its points are clipped or covered. Nobody can click it.
- `likely`: the control is still hit in places, but two or more points are covered by other content (its label may be hidden, or people may click the wrong thing). Also `likely`: nothing hits it but fewer than half of its points could be tested, or the box that hides it already hid content without the spacing (a carousel track or a scroller driven by buttons, which may offer another way to the control), or it shortens its content with an ellipsis on purpose.

A control that is only partly clipped is not reported: it still works where it shows, and the text it loses is `visual/text-spacing-clipped`'s finding.

## Who it affects

People with dyslexia, low vision or cognitive disabilities who read better with more space between lines, words and letters. They use a user style sheet, a browser extension or a bookmarklet to get it. When a control disappears or is covered, they can't finish the task (add to the cart, open the sale page, submit the form).

## How it's measured

The check runs inside the text-spacing check, in the top document:

1. **At rest.** Before the spacing is applied, it lists the page's links, buttons, fields and other controls (up to 150 that are drawn and not disabled) and tests each one with `document.elementFromPoint` at up to 12 points: 20%, 50% and 80% across and down each of its first three line boxes. A point counts as a hit when it lands on the control, inside it, or (for a checkbox or radio button) on its label. A control counts only if at least one point hit it and none was covered or clipped.
2. **With the spacing.** It applies the same overrides as `visual/text-spacing-clipped` and tests those controls again at the same relative points. A point that misses is called **clipped** when it lies outside an ancestor that hides its overflow (`hidden` or `clip`), and **covered** when other content is drawn there.
3. **Control measurement.** For each control that lost points, it turns the spacing off and tests it once more. If the control isn't clickable again without the spacing, something else hid it (an animation, a carousel turning, a script), and nothing is reported.

To reach each control the window is scrolled to it, and only the window: a box that hides its overflow is never scrolled, so a control pushed out of one stays out, as it does for a person. The scroll position is put back afterwards.

Points that can't say anything are not judged:

- outside the viewport, even after scrolling (a control taller than the screen),
- outside a box people can scroll (`overflow: auto` or `scroll`): they can scroll to the control,
- under a fixed or sticky bar, which depends on where the page is scrolled to,
- under a pop-up people put away: a box with a pop-up role (`dialog`, `menu`, `listbox`, `tooltip` and similar), a `popover`, or a positioned box with controls of its own, such as an open menu.

When a control lost its function because text was drawn over it, the overlap of that text and the control isn't also reported by `visual/text-spacing-clipped`: the text stays readable on top, and the control is what is lost.

**Evidence.** The finding names the box that clips the control or the element drawn over it, with the number of points tested, hit and lost (`evidence.data`). With screenshots on, it carries a crop with the spacing (`evidence.screenshot`) and one without it (`evidence.data.beforeScreenshot`).

**Limits.** Controls in shadow roots and frames aren't hit-tested yet (their text spacing is still measured by `visual/text-spacing-clipped`). Controls in a fixed or sticky bar, or covered only by one, are not judged. `clip-path` and `contain: paint` aren't recognized as clipping boxes, so a control only they hide can be missed. Clicks are not simulated: the hit test shows where a click would land, not what the page does with it. Replaying a whole task with the spacing on is a separate check.

## How to fix

Let boxes that hold controls grow with their text: `min-height` instead of `height` ([C36](https://www.w3.org/WAI/WCAG22/Techniques/css/C36)), and no `overflow: hidden` on a box with a fixed size.

```css
/* Before: the button is pushed out of the card body */
.card-body {
  height: 5.75em;
  overflow: hidden;
}
/* After */
.card-body {
  min-height: 5.75em;
}
```

Keep controls in the normal flow, below the text they follow, instead of placing them at a fixed distance under positioned text:

```css
/* Before: the link sits 5.25em below a note laid over the banner */
.promo-note {
  position: absolute;
  top: 12px;
  line-height: 1;
}
.promo-link {
  margin-top: 5.25em;
}
/* After: the note is in the flow, so the link follows it */
.promo-note {
  margin: 0 0 4px;
  line-height: 1;
}
```

## WCAG

[SC 1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) (AA): "no loss of content or functionality". Related failure: [F104](https://www.w3.org/WAI/WCAG22/Techniques/failures/F104). EN 301 549 clause 9.1.4.12.

## Examples

- Barrier (pushed out of a clipping box): [`fixtures/site/visual/text-spacing-control-lost.html`](../../../fixtures/site/visual/text-spacing-control-lost.html)
- Barrier (covered by a positioned note): [`fixtures/site/visual/text-spacing-control-covered.html`](../../../fixtures/site/visual/text-spacing-control-covered.html)
- Correct pattern: [`fixtures/site/visual/text-spacing-control-lost-ok.html`](../../../fixtures/site/visual/text-spacing-control-lost-ok.html)
