---
id: at/reading-order
title: Reading order differs from the visual order
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Reading order differs from the visual order

**Rule:** `at/reading-order` · **WCAG:** 1.3.2 · **Tier:** `needs-review` (`likely` for numbered steps) · **Engine:** `engine-at` (virtual screen reader)

## What it catches

A group of items that CSS shows in a different order than the DOM. Screen readers follow the DOM, so they read the items in a different order than sighted users see them. The rule looks at two kinds of move:

- **Flex and grid** (the fast path): a reversed flex direction (`row-reverse`, `column-reverse`), the `order` property, explicit grid placement or `grid-auto-flow: dense` on the container's children.
- **Floats, positioning and transforms** (by geometry): children that are floated, absolutely positioned, moved by a relative offset, or translated with `transform`, by at least half their own size. This catches the pattern of three steps floated right, which shows the last one in the DOM first, and blocks placed with `position: absolute` in another order than they are written.

For each container, the rule compares the order the virtual screen reader speaks the moved children in with their order on screen: top to bottom, then along the line in the container's writing direction (left to right, or right to left on a right-to-left page, so a row floated right on an Arabic or Hebrew page is in order). It reports only containers where the two differ, so a moved item that still ends up in reading order is fine. `evidence.data.reorderedBy` names the CSS that moved them.

Some moves are left out on purpose, because their place on screen is not a reading sequence:

- boxes pinned with `position: fixed` or `sticky` (page headers, sidebars, cookie banners, chat buttons);
- landmarks (`nav`, `aside`, `main`, `header`, `footer` and their roles) and boxes holding one, dialogs, menus, listboxes, tooltips and popovers;
- controls, and boxes whose only text is inside controls (Tab order is checked by [`keyboard/focus-order-backward`](../keyboard/focus-order-backward.md));
- tiny or off-screen boxes (text only for screen readers, skip links), and boxes with no text, like images;
- multi-column layout (`columns`), which keeps the DOM order column by column.

A control whose own name is reordered is reported by [`at/announcement-order`](announcement-order.md) instead.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Blind screen reader users, who hear step 3 before step 1, or a price before the product it belongs to. Keyboard focus order follows the DOM too, so sighted keyboard users can be confused as well (focusable items are checked separately by `keyboard/focus-order-backward`).

## Tier

Most findings are `needs-review`: [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) only fails when the different order changes the meaning. Three independent product cards in any order are fine; numbered steps are not. The finding asks: "Does reading these items in this order change their meaning?"

When every moved item is numbered (`1.`, `Step 2`, `Third`, `Finally`), the screen shows the numbers in sequence and the screen reader reads them out of sequence, the change of meaning is not in doubt, so the finding is `likely` and asks nothing. Items with no number of their own ("Then", "Next") or two items with the same number keep it a question. The virtual screen reader is a model, so the rule is never a `violation`.

## Evidence

`evidence.announcement` is the spoken order; `evidence.data` has `spokenOrder`, `visualOrder`, `reorderedBy` (the CSS that moved them, for example `float: right` or `position: absolute`) and `direction` (`ltr` or `rtl`). A `likely` finding also has `sequence`.

## How to fix

Write the content in the order it should be read, and don't reorder it with CSS (flex or grid order, right floats, or positioning):

```html
<!-- before: written backwards, flipped back with column-reverse -->
<div style="display: flex; flex-direction: column-reverse">
  <p>Step 3: Drop the parcel off.</p>
  <p>Step 2: Print the label.</p>
  <p>Step 1: Choose the item.</p>
</div>
<!-- after -->
<ol>
  <li>Choose the item.</li>
  <li>Print the label.</li>
  <li>Drop the parcel off.</li>
</ol>
```

## Examples

- Barrier: [`fixtures/site/at/reading-order.html`](../../../fixtures/site/at/reading-order.html)
- Correct pattern: [`fixtures/site/at/reading-order-ok.html`](../../../fixtures/site/at/reading-order-ok.html)
- Barrier (floats and absolute positioning): [`fixtures/site/at/reading-order-float.html`](../../../fixtures/site/at/reading-order-float.html)
- Correct pattern: [`fixtures/site/at/reading-order-float-ok.html`](../../../fixtures/site/at/reading-order-float-ok.html)
