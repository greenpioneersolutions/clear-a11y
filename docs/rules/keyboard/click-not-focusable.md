---
id: keyboard/click-not-focusable
title: Clickable element not reachable by keyboard
engine: engine-keyboard
wcag: [2.1.1]
tier: likely
---

# Clickable element not reachable by keyboard

**Rule:** `keyboard/click-not-focusable` · **WCAG:** 2.1.1 · **Tier:** `likely` (click handler, or a click that changed the page) or `needs-review` (pointer cursor or delegated handler only) · **Engine:** `engine-keyboard`

## What it catches

A `div` or `span` that reacts to mouse clicks but can't receive keyboard focus, with nothing focusable around it that does the same thing.

## Who it affects

Keyboard-only, switch and voice control users can't use the control at all.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard.

- `likely` when a click, mousedown, pointerdown, mouseup or pointerup listener (or `onclick`) is attached directly to the element. A handler is a strong signal, but some handlers only log analytics.
- `likely` when a click on a fresh page load changed the page (see below), for elements found by a pointer cursor or by a delegated handler.
- `needs-review` when only `cursor: pointer` suggests a control and the click wasn't tried or changed nothing visible. A human answers "Does clicking this element do something that keyboard users cannot do another way?". An element found only by a delegated handler is reported only when its click changed the page.

## How to fix

Use a real control:

```html
<!-- Before -->
<span class="wishlist" onclick="save()">Save to wishlist</span>

<!-- After -->
<button type="button" class="wishlist" onclick="save()">Save to wishlist</button>
```

If you must keep the element, add `tabindex="0"`, a `role` and Enter/Space key handlers.

## How it's detected

The engine asks the browser (DevTools protocol `DOMDebugger.getEventListeners` over the whole tree, including shadow roots) which elements have click-like listeners. Elements with `onclick`, and the topmost element of each `cursor: pointer` region, are added. A candidate is reported when it is visible and neither it, an ancestor nor a descendant can take focus (a `<label>` for a control counts as focusable).

**Delegated handlers** (F54, default state). One listener on `document`, `window`, `<body>` or a container often handles clicks for many elements, by testing the event target: `event.target.closest('.thumb')`, `matches('td.editable')` or `classList.contains('card')`. The engine reads the source of each click and double-click listener (up to 200) and resolves those selectors under the listener's element. Matching elements that can't take focus become candidates.

**Clicking to find out** (default state). Candidates a click has to settle (a pointer cursor only, or a delegated match) are clicked on a fresh page load, delegated ones first, at most `keyboard.maxPointerProbes` per page (default 6, shared with [`keyboard/double-click-only`](double-click-only.md); `0` turns it off). The pointer rests on the element first and the engine checks the page holds still; then it clicks and compares the address, the drawn text, the number of rendered elements and the element's own state (`class`, ARIA states, `hidden`). A change makes the finding `likely`, and its message says what the click did. A delegated match whose click changed nothing, or that wasn't clicked (over the limit, or a destructive or setting name), is not reported: "click outside closes the menu" handlers test selectors only to ignore clicks. When the probe runs out of time before every delegated match was clicked, the page view is listed with reason `time-budget` for this rule. A pointer cursor whose click changed nothing keeps its question, since some effects (a sound, a download) can't be seen in the page. While clicking, requests other than GET and HEAD are aborted, navigations to another document get an empty `204` (and count as a change), `window.open` does nothing (and counts), elements with destructive or setting names are never clicked, and afterwards cookies and storage are put back and the page is reloaded.

**Items of composite widgets.** In a listbox, menu, menubar, grid, treegrid or tree, the options, menu items, tree items, cells and rows don't need a Tab stop of their own: Tab reaches the widget once and arrow keys move between its items. So a click handler on an item (`role="option"`, `menuitem`, `menuitemcheckbox`, `menuitemradio`, `treeitem`, `gridcell` or `row`) is not reported when both hold:

- a focusable owner reaches the items: the container itself takes focus (with or without `aria-activedescendant`), a focusable element's `aria-activedescendant` names an item in it, a focusable combobox names the container in `aria-controls` or `aria-owns` (or wraps it, as in ARIA 1.1), or another item of the container is in the Tab order (a roving `tabindex`);
- a keydown, keyup or keypress listener sits on that owner, on an element around it or on the document (read through the DevTools protocol, up to 200 nodes), or the page sets `window.onkeydown`. Listeners added to `window` are not read, because the engine itself listens there while it walks the page.

An item whose widget has no focusable owner, or whose owner listens to no keys, is still reported, and its evidence names the widget (`compositeRole`), the owner found (`compositeOwner`, or `null`) and whether it listens to keys (`compositeKeyListener`). When the listeners can't be read, the item is reported as before. Whether the arrow keys really move through the items is checked by the widgets engine's keyboard contracts (for example [`widgets/combobox-keyboard`](../widgets/combobox-keyboard.md)).

Controls inside a panel without a dialog role, such as a lightbox's close "button" built from a `<span>`, are hidden in the default state. When the engine opens such a panel with its behaviour probe (see [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md#how-its-detected)), it runs this check on the controls inside it. It skips this when the trigger is a button the state explorer clicks itself, because the explorer opens the panel as a state where this check already runs.

## Limitations

- Delegated handlers are found only when their source names a selector (`closest`, `matches`, `classList.contains`). Frameworks that dispatch every event from one root listener (React) and jQuery's `.on('click', '.card', ...)` don't, so those elements are found only by their pointer cursor.
- Elements with `tabindex="-1"` are focusable and skipped; composite widgets with roving tabindex are checked by the widgets engine.
- A key listener on the composite widget's owner shows the keyboard can reach the items, not that the arrow keys do: a handler that only listens for Escape counts. The widgets engine's contracts press the keys.

## Examples

- Barrier: [`fixtures/site/keyboard/click-not-focusable.html`](../../../fixtures/site/keyboard/click-not-focusable.html), [`clickable-div.html`](../../../fixtures/site/keyboard/clickable-div.html), [`click-not-focusable-delegated.html`](../../../fixtures/site/keyboard/click-not-focusable-delegated.html) (a jQuery-lightbox-style gallery opened by a document click handler)
- Correct pattern: [`fixtures/site/keyboard/click-not-focusable-ok.html`](../../../fixtures/site/keyboard/click-not-focusable-ok.html), [`click-not-focusable-delegated-ok.html`](../../../fixtures/site/keyboard/click-not-focusable-delegated-ok.html), [`click-not-focusable-composite-ok.html`](../../../fixtures/site/keyboard/click-not-focusable-composite-ok.html) (an open combobox list whose options have click handlers and are reached with arrow keys)
