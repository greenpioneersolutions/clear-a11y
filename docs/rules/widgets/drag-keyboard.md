---
id: widgets/drag-keyboard
title: Dragging with no keyboard way to do the same thing
engine: engine-widgets
wcag: [2.1.1, 2.5.7]
tier: likely
---

# Dragging with no keyboard way to do the same thing

**Rule:** `widgets/drag-keyboard` · **WCAG:** 2.1.1, 2.5.7 · **Tier:** `likely` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

Sortable lists, kanban boards, sliders built from a draggable handle and upload areas that work only with a mouse drag. The engine looks for:

- items with `draggable="true"` (grouped by their list);
- drag handles: elements with their own `mousedown` or `pointerdown` listener and a `grab` or `move` cursor, or with both a down and a move listener (buttons and links need the cursor);
- markup that says an element is dragged: an `aria-roledescription` such as "draggable" or "sortable", `aria-grabbed`, and the markup of react-beautiful-dnd, jQuery UI and Angular CDK;
- drop zones: elements with their own `drop` listener and nothing draggable in or around them.

Lists whose columns share a parent (a board) are reported once, on the board. Native form controls and widgets with their own keyboard contract (`role="slider"`, `scrollbar` or `separator`) are left out: [`widgets/slider-keyboard`](slider-keyboard.md) checks custom sliders.

Then it looks for a keyboard way to do the same job:

1. **A control nearby.** A button, link or menu item named like a move ("Move up", "Move to Done", "Reorder"), a select, or a number, range or spin field, in the item, its list or the list's parent. For drop zones, a file field (hidden ones count, since drop zone libraries open them on click) or a button. If there is one, the rule says nothing.
2. **Keys on the handle.** When the item or a handle in it takes focus, the engine presses the keys drag-and-drop libraries document, each sequence on a fresh page: Space, Down Arrow, Space; Space, Right Arrow, Space; then the same with Enter. If the item changes place (in its list, to another list or on screen), the rule says nothing. These presses run under the same safety rules as the other widget probes: no requests other than GET and HEAD, no navigation to another page, no new windows, cookies and storage put back, and handles with destructive names are never pressed.

## Who it affects

- Keyboard-only and switch users, who can't drag at all.
- Screen reader users, who move through the page with keys.
- People who use a head pointer, eye gaze or a trackball, or who have tremors, and can click but can't hold a press while moving. A button next to the drag area helps them too.

## Tier

This rule never reports a `violation`: the engine can't be sure it pressed every key a page listens for, or that no other page offers the same function.

- `likely`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) and [2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html): nothing in the item can take focus, the item has no other controls, and there is no move control nearby. Also `likely` when the handle takes focus and says it can be dragged (`aria-roledescription`, `aria-grabbed`, or a library whose handles take Space and the arrow keys), but the documented keys move nothing.
- `needs-review`, WCAG 2.1.1: the item has other controls (an actions menu, a link to its details) that might move it, the handle takes focus but declares no keys and moves on none, the keys got an answer (a live region message, `aria-pressed`) but the item stayed, or the area is a drop zone. Answer the question in the finding: can keyboard users do the same another way?

2.5.7 is cited as well whenever no control near the item offers a way without dragging. Understanding 2.1.1 exempts only functions that depend on the path of the pointer, such as freehand drawing; moving an item from one place to another does not depend on the path. [`at/drag-without-alternative`](../at/drag-without-alternative.md) covers the pointer side (2.5.7, 2.5.1) on its own, including swipes.

## How to fix

Keep dragging, and add a keyboard way. The simplest is buttons next to each item, which also help people who can't drag with a pointer:

```html
<li draggable="true">
  <span>Campus tour</span>
  <button type="button">Move up: Campus tour</button>
  <button type="button">Move down: Campus tour</button>
</li>
```

Or make the handle a focusable control that picks the item up with Space, moves it with the arrow keys and drops it with Space, says so in its description, and announces each move in a live region (dnd-kit and react-beautiful-dnd do this by default):

```html
<p id="board-help">Press Space to pick a card up, the arrow keys to move it, Space to drop it.</p>
<span role="button" tabindex="0" aria-roledescription="draggable" aria-describedby="board-help">
  Move <span class="visually-hidden">Put up signs</span>
</span>
<p role="status"></p>
```

For a value set by dragging a thumb, use `<input type="range">`, or follow the [slider pattern](https://www.w3.org/WAI/ARIA/apg/patterns/slider/). For an upload area, add a file field. See the APG example [listbox with rearrangeable options](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/examples/listbox-rearrangeable/).

## Examples

- Barrier: [`fixtures/site/widgets/drag-keyboard.html`](../../../fixtures/site/widgets/drag-keyboard.html) (a running order reordered only by HTML drag and drop, a board whose focusable handles ignore every key, a volume dot that can't take focus, and an upload area with no file field)
- Correct pattern: [`fixtures/site/widgets/drag-keyboard-ok.html`](../../../fixtures/site/widgets/drag-keyboard-ok.html) (Move up and Move down buttons, board handles that move with Space and the arrow keys, a native range input and a drop zone with a file field)
