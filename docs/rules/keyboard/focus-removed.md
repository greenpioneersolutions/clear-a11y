---
id: keyboard/focus-removed
title: Focus removed by script
engine: engine-keyboard
wcag: [2.4.7, 2.1.1, 3.2.1]
tier: violation
---

# Focus removed by script

**Rule:** `keyboard/focus-removed` · **WCAG:** 2.4.7, 3.2.1, and 2.1.1 for controls · **Tier:** `violation` · **Engine:** `engine-keyboard`

## What it catches

Tab reaches a link, button or field, and a script takes focus away from it straight away, so nothing has focus. The usual cause is an old trick to hide the focus outline: `onfocus="this.blur()"`, or a `focus` listener that calls `blur()`, now or on the next tick. This is [failure F55](https://www.w3.org/WAI/WCAG22/Techniques/failures/F55). A script that moves the focused element (or its container) to another place in the page, as some looping carousels do, loses focus the same way and is reported too: the user is left with nothing focused either way.

## Who it affects

Sighted keyboard-only and switch users can't see where they are: there is no focused element to show. They can't activate the control either: Enter and Space have nothing to act on, so a link that blurs itself can only be followed with a mouse. Screen reader users hear nothing for the control, or hear focus land on the page.

## WCAG and tier

F55 is a documented failure of three success criteria, and the finding lists them all:

- [2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html): nothing shows where keyboard focus is.
- [3.2.1 On Focus](https://www.w3.org/WAI/WCAG22/Understanding/on-focus.html): receiving focus changes the context (focus is moved away).
- [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): the control can't be operated from the keyboard. Added only when the element is a control (a link with an `href`, a button, a form field or an ARIA widget role). A focusable element with nothing to operate gets 2.4.7 and 3.2.1.

It is a `violation` because the measurement is direct: the walk pressed Tab, the element received focus, and one tick later, with no other key pressed, nothing had focus.

## How to fix

Don't remove focus from a focus handler. If the aim was to hide the outline, style focus instead:

```html
<!-- Before -->
<a href="/cakes" onfocus="this.blur()">Cakes</a>

<!-- After -->
<a href="/cakes">Cakes</a>
<style>
  a:focus-visible {
    outline: 3px solid #1a5fb4;
    outline-offset: 2px;
  }
</style>
```

To hide the outline only for mouse clicks, rely on `:focus-visible` (browsers don't show it for most mouse clicks) rather than script.

## How it's detected

During the Tab walk the engine reads each press one tick later (after one macrotask, so a `setTimeout(() => el.blur(), 0)` is caught too). A small listener in the page logs the elements that receive `focus`, and the walk clears the log right before each Tab press. It is a capture listener on `window`, so it runs before handlers on the element or the document. When nothing has focus at the read, the first element logged for that press (the one Tab reached, even if its handler passed focus on before it was lost) is recorded as a dropped stop, and the walk carries on: the browser keeps its place in the Tab order, so the next Tab moves past it, as it does for a real user.

Each dropped stop is reported once, by this rule only:

- `keyboard/focus-not-visible` never measures a dropped stop, because there is no focused state to compare.
- `keyboard/context-change-on-focus` leaves removed focus to this rule. It still reports focus moved to another element (`likely`).

### One finding per cause

Pages that use this trick usually put the same handler on every link, so the fix is one change. After the walk, the engine reads what removes focus from each dropped stop: the inline `onfocus` or `onfocusin` attribute (its text, with runs of spaces collapsed), or else a function set as the element's `onfocus` property (its source). Stops with the same handler, and the same WCAG list (controls and plain focusable elements are kept apart), are one finding on the first of them in Tab order. That finding keeps the id it would have had on its own, and lists the others:

- the message names up to three of them and says how many more there are;
- `evidence.data.sameCause` holds `stops` (how many elements share the cause, the first included), `cause` (the handler, for example `onfocus="blur();"`) and `selectors` (the other elements, up to 25);
- the focus path and screenshot are those of the first element.

For example, a page with 14 links that each have `onfocus="blur();"` gets one finding, not 14, so the per-rule limit (`keyboard.maxFindingsPerRule`) no longer drops findings and leaves the page view partial. A stop whose cause can't be read, such as a listener added with `addEventListener` or an element inside a frame, is still a finding of its own.

## Limitations

- Elements that are hidden, visually hidden (clipped, like an `sr-only` skip link that shows only while focused) or smaller than 4 px when the walk reads them are not reported: a hidden element loses focus because it disappeared, a 1-pixel sentinel is part of a focus trap, and a visually hidden one can't be told apart from either.
- An element removed from the page when it receives focus is not reported.
- Focus removed by a timer later than one tick is not caught.
- Focus moved to another element, not removed, is `keyboard/context-change-on-focus` (`likely`).
- In an overlay state, stops behind the open overlay are left to the page's default state.
- Two different listeners added with `addEventListener` can't be told apart from the page, so they are never grouped: each element is its own finding, and more than `keyboard.maxFindingsPerRule` of them still leave the page view partial (reason `cap`).

## Examples

- Barrier: [`fixtures/site/keyboard/focus-removed.html`](../../../fixtures/site/keyboard/focus-removed.html) (menu links call `blur()` on focus; a button blurs itself on the next tick)
- Correct pattern: [`fixtures/site/keyboard/focus-removed-ok.html`](../../../fixtures/site/keyboard/focus-removed-ok.html) (a custom focus style, a focus handler that only highlights a box, and a mouse-only `mousedown` trick)
