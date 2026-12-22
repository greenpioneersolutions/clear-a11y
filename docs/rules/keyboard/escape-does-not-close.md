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

Keyboard users expect Escape to dismiss overlays. Without it they have to find a close button, and screen reader users may not know where it is. When there is no close button either, keyboard users can't dismiss the overlay at all.

## WCAG and tier

Escape is a convention from the [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), not a WCAG requirement in itself. [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) asks that the overlay can be closed from the keyboard, not that Escape does it. So the tier is always `needs-review`, and the question depends on what else closes it:

- **A Close button Tab reaches.** When the overlay has a visible close control (named Close, Dismiss, Cancel, Done or ×) that is in the Tab order and closes it when pressed, keyboard users have a way out. The finding is a question about Escape only: "Tab reaches a visible close button (`#close`) that closes this dialog, so keyboard users have a way out. Should Escape close it as well here, for example because people use it often or it covers most of the page?". The benchmark doesn't count these as missed issues ([decision](../../decisions/2026-12-21-escape-with-close-button-is-a-question.md)). `evidence.data.closeButton` is `true`.
- **Escape is the only keyboard way out.** When no close control was found, Tab can't reach it, or pressing it left the overlay open, the message says which, and the question is "Escape leaves this dialog open and no working close button was found. Is there another obvious keyboard way to close it, so Escape is not needed?". `evidence.data.closeButton` is `false`.

When there is no keyboard way out at all and focus can't leave, `keyboard/keyboard-trap` reports it as a violation instead.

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

Only in overlay states handed over by the state explorer (`ctx.stateMeta.kind` is `modal`, `dialog`, `alertdialog`, `menu`, `popover` or `overlay`). The engine finds the open overlay (the trigger's `aria-controls` target, or the visible `dialog[open]`, `[role=dialog]`, `[aria-modal=true]`, `[role=menu]`, `[role=listbox]` or open popover), moves focus inside it if needed, presses Escape and checks whether it is still visible. If it is, the engine looks for a visible close control inside it, records whether it is in the Tab order (`tabindex` 0 or more, not disabled, not inside an `inert` subtree, `evidence.data.closeControlTabbable`), and presses Enter on it to see whether it closes the overlay.

A `menu`, `popover` or `overlay` state is checked only when what it opened is an overlay, drawn over the page: a `<dialog>`, `role="dialog"` or `role="alertdialog"`, `aria-modal="true"`, `role="menu"` or `role="listbox"`, an open popover, content with computed `position: absolute` or `fixed` (or inside a box that is, up to the box that also holds the trigger), or content painted on top of other page content. The state explorer also calls a button that shows a list of links a `menu`; when that list opens in the page flow and pushes the page down, it is the ARIA Authoring Practices [disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/), which asks for no Escape key, so the engine asks nothing about it. Dialog states are always checked. The same check runs on panels without a dialog role that the engine recognizes by behaviour in the default state (see [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md#how-its-detected)).

## Limitations

- Needs the state explorer (S03) to open the overlay; in the default state there is nothing to check.
- A list shown in the page flow inside a `position: fixed` header that also holds its button is still an overlay when it is painted over the page below; one that pushes the page down is not.
- Only controls named like a close button count. A button that closes the dialog under another name, such as "Show results" or "Apply", isn't recognized, so the question asks whether there is another keyboard way out.
- Overlays without dialog/menu markup and without `aria-controls` on the trigger are found only by the behaviour probe: when the page holds them hidden, `position: fixed` (at least 3% of the viewport) or `absolute` (at least 50%), and a script-driven trigger opens them.

## Examples

- Barrier: [`fixtures/site/keyboard/escape-does-not-close.html`](../../../fixtures/site/keyboard/escape-does-not-close.html) (a dialog with no close button: Escape is the only keyboard way out)
- Question only: [`fixtures/site/states/modal-focus.html`](../../../fixtures/site/states/modal-focus.html) (a dialog whose Close button Tab reaches; Escape is asked about, not expected)
- Barrier: [`fixtures/site/keyboard/escape-does-not-close-menu.html`](../../../fixtures/site/keyboard/escape-does-not-close-menu.html) (a dropdown of links drawn over the page)
- Correct pattern: [`fixtures/site/keyboard/escape-does-not-close-ok.html`](../../../fixtures/site/keyboard/escape-does-not-close-ok.html)
- Correct pattern: [`fixtures/site/keyboard/escape-does-not-close-disclosure-ok.html`](../../../fixtures/site/keyboard/escape-does-not-close-disclosure-ok.html) (links shown in the page flow, not an overlay)
