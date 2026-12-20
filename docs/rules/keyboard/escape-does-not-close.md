---
id: keyboard/escape-does-not-close
title: Escape does not close the overlay
engine: engine-keyboard
wcag: [2.1.1]
tier: needs-review
---

# Escape does not close the overlay

**Rule:** `keyboard/escape-does-not-close` · **WCAG:** 2.1.1 · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

A dialog, menu or popover stays open when you press Escape inside it.

## Who it affects

Keyboard users expect Escape to dismiss overlays. Without it they have to find a close button, and screen reader users may not know where it is.

## WCAG and tier

Escape is a convention from the [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), not a WCAG requirement in itself. It is only a [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) failure when there is no other keyboard way to close the overlay, so the tier is `needs-review` with the question "Is there another obvious keyboard way to close this overlay, so Escape is not needed?". When there is no keyboard way out at all and focus can't leave, `keyboard/keyboard-trap` reports it as a violation instead.

## How to fix

Close on Escape and return focus to the trigger. Native `<dialog>` opened with `showModal()` does both for you.

```js
dialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    close();
    trigger.focus();
  }
});
```

## How it's detected

Only in overlay states handed over by the state explorer (`ctx.stateMeta.kind` is `modal`, `dialog`, `alertdialog`, `menu`, `popover` or `overlay`). The engine finds the open overlay (the trigger's `aria-controls` target, or the visible `dialog[open]`, `[role=dialog]`, `[aria-modal=true]`, `[role=menu]`, `[role=listbox]` or open popover), moves focus inside it if needed, presses Escape and checks whether it is still visible.

A `menu`, `popover` or `overlay` state is checked only when what it opened is an overlay, drawn over the page: a `<dialog>`, `role="dialog"` or `role="alertdialog"`, `aria-modal="true"`, `role="menu"` or `role="listbox"`, an open popover, content with computed `position: absolute` or `fixed` (or inside a box that is, up to the box that also holds the trigger), or content painted on top of other page content. The state explorer also calls a button that shows a list of links a `menu`; when that list opens in the page flow and pushes the page down, it is the ARIA Authoring Practices [disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/), which asks for no Escape key, so the engine asks nothing about it. Dialog states are always checked. The same check runs on panels without a dialog role that the engine recognizes by behaviour in the default state (see [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md#how-its-detected)).

## Limitations

- Needs the state explorer (S03) to open the overlay; in the default state there is nothing to check.
- A list shown in the page flow inside a `position: fixed` header that also holds its button is still an overlay when it is painted over the page below; one that pushes the page down is not.
- Overlays without dialog/menu markup and without `aria-controls` on the trigger are found only by the behaviour probe: when the page holds them hidden, `position: fixed` (at least 3% of the viewport) or `absolute` (at least 50%), and a script-driven trigger opens them.

## Examples

- Barrier: [`fixtures/site/keyboard/escape-does-not-close.html`](../../../fixtures/site/keyboard/escape-does-not-close.html)
- Barrier: [`fixtures/site/keyboard/escape-does-not-close-menu.html`](../../../fixtures/site/keyboard/escape-does-not-close-menu.html) (a dropdown of links drawn over the page)
- Correct pattern: [`fixtures/site/keyboard/escape-does-not-close-ok.html`](../../../fixtures/site/keyboard/escape-does-not-close-ok.html)
- Correct pattern: [`fixtures/site/keyboard/escape-does-not-close-disclosure-ok.html`](../../../fixtures/site/keyboard/escape-does-not-close-disclosure-ok.html) (links shown in the page flow, not an overlay)
