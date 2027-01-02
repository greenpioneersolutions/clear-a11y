---
id: widgets/dialog-controls-keyboard
title: Every control in an open dialog or lightbox can be reached with the keyboard
engine: engine-widgets
wcag: [2.1.1]
tier: violation
---

# Every control in an open dialog or lightbox can be reached with the keyboard

**Rule:** `widgets/dialog-controls-keyboard` · **WCAG:** 2.1.1 · **Tier:** `violation` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

A dialog or lightbox opens, focus goes into it, but some of its buttons or links never take focus. Typical causes:

- A close, previous or next button with `tabindex="-1"`.
- A hand-written focus trap that cycles through only some of the controls.

This is the audit finding "the lightbox close button doesn't receive focus" when the button is a real `<button>`. A `<div>` with a click handler can't take focus at all. That case is [`keyboard/click-not-focusable`](../keyboard/click-not-focusable.md).

The engine checks two kinds of overlay:

- **Dialogs**: `role="dialog"`, `role="alertdialog"` or `<dialog>`, opened from a trigger linked with `aria-controls` or `aria-haspopup="dialog"`, the same ones [`widgets/dialog-initial-focus`](dialog-initial-focus.md) opens.
- **Lightboxes**, found by their markup: a link to an image file that wraps an `<img>`; `data-lightbox`, `data-fancybox`, `data-glightbox`, `data-gallery`, `data-toggle="lightbox"`, `data-pswp-width` or `data-lg-size`; or the classes `lightbox`, `glightbox` or `fancybox`. The engine tests one trigger per gallery. It opens the lightbox with Enter (a click if Enter does nothing). The lightbox is the layer that appeared over the page, fixed or absolutely positioned and covering at least a tenth of the viewport. While it tests, requests other than GET are blocked and navigations to the image file are stopped.

With the overlay open, on a fresh page each time:

1. **Walk.** The engine presses Tab (up to twice the number of controls), then Shift+Tab if Tab missed some. It records which shown buttons, links and fields take focus.
2. **Other keys.** For a missed close control, it presses Escape once to see whether the overlay closes. For missed previous or next controls, it presses Right and Left Arrow to see whether the shown image or text changes.

The engine reads the role of a control from its name: "Close", "Dismiss", "Cancel" and "×" are close controls; "Previous", "Next", "‹" and "›" are previous and next controls. Members of widgets with a roving tabindex (tabs, listboxes, menus, toolbars, radio groups, grids, trees) are left out, because only one of them is meant to be in the Tab order.

## Who it affects

Keyboard-only and switch users see a button they can't reach: they can't close the dialog, can't move to the next photo, or can't use an action such as Download. If the close button is the only way out, they are stuck until they reload the page.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): a shown control that neither Tab nor Shift+Tab reaches, and no other key does its job. For a close control, Escape doesn't close the overlay either. For previous or next controls, the arrow keys don't change the item. For any other control, no alternative is known. These are measured key presses, so the result is certain.
- `needs-review`: Tab skips the close control, but Escape closes the overlay. The dialog can be closed from the keyboard, but nothing tells keyboard users so, and the button they can see doesn't work for them.

Not reported:

- previous and next controls that Tab skips when the arrow keys do their job;
- a dialog focus never enters, since no control took focus at all: [`widgets/dialog-initial-focus`](dialog-initial-focus.md) and [`keyboard/overlay-focus-not-moved`](../keyboard/overlay-focus-not-moved.md) report that;
- focus that leaves the overlay, and focus that isn't returned: [`keyboard/overlay-focus-not-contained`](../keyboard/overlay-focus-not-contained.md) and [`keyboard/focus-not-returned`](../keyboard/focus-not-returned.md) report those.

## How to fix

Keep every control of the dialog in the Tab order, and make a focus trap cycle through all of them. A native `<dialog>` opened with `showModal()` does both for you, and closes on Escape:

```html
<dialog id="share" aria-labelledby="share-title">
  <h2 id="share-title">Share this jacket</h2>
  <button type="button">Copy link</button>
  <button type="button">Email a friend</button>
  <button type="button" id="share-close">Close</button>
</dialog>
<script>
  openButton.addEventListener('click', () => share.showModal());
  document.getElementById('share-close').addEventListener('click', () => share.close());
  share.addEventListener('close', () => openButton.focus());
</script>
```

If you write your own trap, cycle through the dialog's real controls in order and don't give any of them `tabindex="-1"`:

```js
lightbox.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  event.preventDefault();
  const buttons = [...lightbox.querySelectorAll('button')];
  const at = buttons.indexOf(document.activeElement);
  const step = event.shiftKey ? -1 : 1;
  buttons[(at + step + buttons.length) % buttons.length].focus();
});
```

In a lightbox, make close, previous and next real `<button>` elements. Left and Right Arrow are a good shortcut, not a replacement for buttons people can reach.

## Examples

- Barrier: [`fixtures/site/widgets/dialog-controls-keyboard.html`](../../../fixtures/site/widgets/dialog-controls-keyboard.html): a lightbox whose Previous and Next buttons Tab skips, and a share dialog whose Close button Tab skips while Escape does nothing.
- Correct pattern: [`fixtures/site/widgets/dialog-controls-keyboard-ok.html`](../../../fixtures/site/widgets/dialog-controls-keyboard-ok.html)
