---
id: keyboard/overlay-focus-not-contained
title: Focus not kept inside the open overlay
engine: engine-keyboard
wcag: [2.4.3]
tier: needs-review
---

# Focus not kept inside the open overlay

**Rule:** `keyboard/overlay-focus-not-contained` · **WCAG:** 2.4.3 · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

A panel opens on top of the page, such as a lightbox or photo viewer. While it is still open, pressing Tab moves keyboard focus out of the panel to links and buttons on the page behind it.

## Who it affects

Keyboard-only and switch users lose their place: focus goes under the panel, often where they can't see it, and they have to Tab back to find the panel again. Screen reader users may move on to page content that the panel is meant to block, without knowing the panel is still open.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) asks that focus moves in an order that keeps meaning and operability. Focus that leaves an open modal panel for the content it covers breaks that. The [ARIA Authoring Practices dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) keeps Tab and Shift+Tab inside a modal dialog.

The tier is `needs-review`. WCAG doesn't require every panel to keep focus: a non-modal panel (a chat window, a side panel you can work next to) may let focus out on purpose. A person answers: "Is this panel modal, meant to be dealt with before the rest of the page? If so, focus should stay inside it until it is closed."

## How to fix

If the panel is modal, use a native `<dialog>` opened with `showModal()`: the browser keeps focus inside, makes the page behind it inert and closes it on Escape. With a custom panel, give it `role="dialog"`, `aria-modal="true"` and a name, make the rest of the page `inert` while it is open, and move focus back to the control that opened it when it closes.

```html
<dialog id="viewer" aria-labelledby="viewer-title">
  <h2 id="viewer-title">Sunrise over the harbour</h2>
  <button type="button" id="close-viewer">Close</button>
</dialog>
<script>
  const viewer = document.getElementById('viewer');
  openButton.addEventListener('click', () => viewer.showModal());
  document.getElementById('close-viewer').addEventListener('click', () => viewer.close());
  viewer.addEventListener('close', () => openButton.focus());
</script>
```

If the panel isn't modal, place it in the page right after the control that opens it, so the Tab order still makes sense.

## How it's detected

Overlays without a dialog role are found by what they do (see [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md#how-its-detected)). In the default state, when the page holds a hidden `position: fixed` element (or a hidden `position: absolute` element placed against the page), the engine presses Enter on up to `keyboard.maxOverlayProbes` likely triggers (default 6), each on a fresh page load. Content that appears on top of the page counts as an overlay when it is `fixed` and covers at least 3% of the viewport, or `absolute` and covers at least 50%.

On such an overlay, the engine moves focus to its first control and presses Tab up to the number of controls inside plus two (12 at most). It reports the first press that puts focus on an element outside the overlay while the overlay is still open. A press that takes focus to the browser's own toolbar is not counted: Chromium lets Tab leave even a native modal dialog that way, and the next press comes back inside.

## Limitations

- Only overlays recognized by behaviour are checked. Declared dialogs (`<dialog>`, `role="dialog"`, `aria-modal`) are opened by the state explorer, and their focus walk is not yet checked for focus leaving them.
- Overlays built from nothing when the trigger is pressed (no hidden element in the page beforehand) are not probed.
- Only triggers a keyboard user can reach with Tab are pressed, and only ones that can't submit a form or leave the page. See the safety rules under [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md#how-its-detected).

## Examples

- Barrier: [`fixtures/site/keyboard/overlay-focus-not-contained.html`](../../../fixtures/site/keyboard/overlay-focus-not-contained.html)
- Correct pattern: [`fixtures/site/keyboard/overlay-focus-not-contained-ok.html`](../../../fixtures/site/keyboard/overlay-focus-not-contained-ok.html)
