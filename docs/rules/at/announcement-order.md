---
id: at/announcement-order
title: "A control's name is read in a different order than it is shown"
engine: engine-at
wcag: [1.3.2]
tier: likely
---

# A control's name is read in a different order than it is shown

**Rule:** `at/announcement-order` · **WCAG:** 1.3.2 · **Tier:** `likely` · **Engine:** `engine-at` (virtual screen reader)

## What it catches

A link or button whose accessible name is built from several visible pieces, and the pieces are announced in a different order than they appear on screen:

- text inside the control that CSS reorders (`order`, a reversed flex direction, grid placement): the card shows "Save 20%" above "Desk lamp" and is announced "link, Desk lamp Save 20%";
- `aria-labelledby` pointing at pieces inside the control in a different order than they are shown.

Names that use `aria-labelledby` to combine the control with text outside it ("Remove" + "Desk lamp") are left alone: that order is a choice, not an accident.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Screen reader users who can see the screen hear a different label than they read. Voice control users who say the words in the order they see them may not reach the control. See also [`voice/no-match`](../voice/no-match.md).

## Tier

`likely`: the difference in order is measured, but whether it changes the meaning ([Understanding 1.3.2](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html)) is a judgment call, and a real screen reader may phrase the name differently.

## Evidence

`evidence.announcement` is the name as announced; `evidence.data` has `spokenParts` (the pieces of the name in the order they are read) and `visualParts` (the same pieces in the order they are shown), and `itemBoxes`, each piece's box (`x`, `y`, `width`, `height` in page CSS px) in the order of `spokenParts`. When screenshots are on, `evidence.screenshot` is a crop around the pieces and `screenshotClip` says which part of the page it shows. The HTML report shows the two orders side by side, each piece tagged with where it sits in the other order, numbers each piece on the screenshot crop in the order it is announced, and lists the finding in its **Reading order** view.

## How to fix

Put the pieces in the DOM in the order they are shown:

```html
<!-- before -->
<a class="deal" href="/desk-lamp">
  <span>Desk lamp</span>
  <span class="badge" style="order: -1">Save 20%</span>
</a>
<!-- after -->
<a class="deal" href="/desk-lamp">
  <span class="badge">Save 20%</span>
  <span>Desk lamp</span>
</a>
```

## Examples

- Barrier: [`fixtures/site/at/announcement-order.html`](../../../fixtures/site/at/announcement-order.html)
- Correct pattern: [`fixtures/site/at/announcement-order-ok.html`](../../../fixtures/site/at/announcement-order-ok.html)
