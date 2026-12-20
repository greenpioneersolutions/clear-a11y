---
id: keyboard/double-click-only
title: Action that only a double-click can do
engine: engine-keyboard
wcag: [2.1.1]
tier: likely
---

# Action that only a double-click can do

**Rule:** `keyboard/double-click-only` · **WCAG:** 2.1.1 · **Tier:** `likely`, or `needs-review` when a key does something else · **Engine:** `engine-keyboard`

## What it catches

Something that happens when you double-click an element, with no way to do it from the keyboard. Common cases:

- a to-do list or table where double-clicking the text opens it for editing (TodoMVC, inline-editing data tables);
- a file or item list where double-clicking opens the item;
- a map or canvas where double-clicking adds or zooms.

## Who it affects

Keyboard-only users, switch users and many voice control users can't use the feature at all. Some people with tremors also find a double-click hard to make.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard. Handlers for a mouse-only event like `dblclick` are failure [F54](https://www.w3.org/WAI/WCAG22/Techniques/failures/F54) when nothing else does the same.

- `likely` when a double-click changed the page and the keyboard can't do the same: the element can't take focus and Enter on the buttons near it does something else or nothing, or it takes focus and Enter, F2 and Space change nothing.
- `needs-review` when a key pressed on the element changed the page, but not the way the double-click did. A person answers: "Does that key give keyboard users the same feature?"

Not reported: double-clicks that change nothing, and elements where a key, or Enter on a nearby button (an "Edit" button), leaves the page exactly as the double-click did.

## How to fix

Add a visible control that does the same, and support the keys people expect on focusable items:

```html
<!-- Before: rename on double-click only -->
<li>
  <input type="checkbox" aria-label="Done: Pick up oat milk" /><span class="todo-text"
    >Pick up oat milk</span
  >
</li>

<!-- After: an Edit button runs the same code -->
<li>
  <input type="checkbox" aria-label="Done: Pick up oat milk" />
  <span class="todo-text">Pick up oat milk</span>
  <button type="button" aria-label="Edit Pick up oat milk">Edit</button>
</li>
```

For items that take focus (a file in a list, a grid cell), also run the action on Enter, and on F2 for "edit", as file managers and spreadsheets do.

## How it's detected

In the default state the engine reads every click and double-click listener on the page through the DevTools protocol, including their source. An element counts when it has its own `dblclick` listener or `ondblclick` attribute, or when a double-click listener on a container tests targets with a selector it matches (`event.target.closest('.todo-text')`). Then, each on a fresh page load and under the same guard as the other probes (no requests other than GET and HEAD, navigations away answered with an empty `204` and counted, `window.open` stubbed and counted, cookies and storage put back afterwards):

1. the pointer rests on the element, the engine checks the page holds still, then double-clicks it and compares the page: address, drawn text, the number of rendered elements and the element's own state (`class`, ARIA states, `hidden`, `contenteditable`);
2. when something changed, it presses Enter, F2 and Space on the element (or the control around it), then Enter on up to three buttons near it, each on a fresh load, until one leaves the page with the same address, text and rendered elements as the double-click.

At most `keyboard.maxPointerProbes` elements are tried per page (default 6, shared with the click probe of [`keyboard/click-not-focusable`](click-not-focusable.md); `0` turns both off). Elements whose names look destructive or record a setting are never tried. When the probes run out of time before every double-click target was tried, the page view is listed with reason `time-budget` for this rule. An element `keyboard/click-not-focusable` already reports is not reported again here.

## Limitations

- Handlers attached by frameworks that dispatch every event from one root listener (React) don't name the elements they handle, so delegated double-clicks there are not found.
- A key or button that does the same thing but leaves a slightly different page (other text, one more element) doesn't count as the same: the element is reported, as `needs-review` when the different result came from a key on the element itself.

## Examples

- Barrier: [`fixtures/site/keyboard/double-click-only.html`](../../../fixtures/site/keyboard/double-click-only.html) (a TodoMVC-style list and a file-manager-style item)
- Correct pattern: [`fixtures/site/keyboard/double-click-only-ok.html`](../../../fixtures/site/keyboard/double-click-only-ok.html)
