---
id: at/reading-order
title: Reading order differs from the visual order
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Reading order differs from the visual order

**Rule:** `at/reading-order` · **WCAG:** 1.3.2 · **Tier:** `needs-review` · **Engine:** `engine-at` (virtual screen reader)

## What it catches

A group of items that CSS shows in a different order than the DOM: a reversed flex direction (`row-reverse`, `column-reverse`), the `order` property, explicit grid placement or `grid-auto-flow: dense`. Screen readers follow the DOM, so they read the items in a different order than sighted users see them.

The rule compares, for each such container, the order the virtual screen reader speaks its children in with their order on screen (top to bottom, then left to right). It reports only containers where the two differ, so a moved item that still ends up in reading order is fine. A control whose own name is reordered is reported by [`at/announcement-order`](announcement-order.md) instead.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Blind screen reader users, who hear step 3 before step 1, or a price before the product it belongs to. Keyboard focus order follows the DOM too, so sighted keyboard users can be confused as well (focusable items are checked separately by `keyboard/focus-order-backward`).

## Tier

`needs-review`: [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) only fails when the different order changes the meaning. Three independent product cards in any order are fine; numbered steps are not. The finding asks: "Does reading these items in this order change their meaning?"

## Evidence

`evidence.announcement` is the spoken order; `evidence.data` has `spokenOrder`, `visualOrder` and `reorderedBy` (the CSS that moved them).

## How to fix

Write the content in the order it should be read, and don't reorder it with CSS:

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
