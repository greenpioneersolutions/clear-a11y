---
id: states/focus-lost-after-change
title: Focus lost after an in-page change
engine: engine-states
wcag: [2.4.3]
tier: likely
---

# Focus lost after an in-page change

**Rule:** `states/focus-lost-after-change` · **WCAG:** 2.4.3 · **Tier:** `likely` (`needs-review` for a client-side route change) · **Engine:** `engine-states`

## What it catches

A keyboard user presses a button that changes the page in place, and the button itself goes away: "Dismiss" removes a notice, "Load more" adds items and then removes itself, a filter rebuilds the list together with its toolbar, "Close" hides a panel, or a button switches to another client-side view. Nothing moves focus, so it falls back to the page body (or stays on an element that is now hidden):

```html
<div id="notice">
  <p>The office is closed on Friday afternoon.</p>
  <button type="button" onclick="notice.remove()">Dismiss notice</button>
</div>
```

After the press, the focused element no longer exists. The page looks fine to a mouse user, and a scan of the page as it loads can't see the problem: it only shows up when someone presses the button with the keyboard.

## Who it affects

Screen reader users lose their place: their reading position jumps to the top of the page or somewhere unpredictable, and nothing tells them what happened. Keyboard-only and switch users can't see where focus is, and in some browsers the next Tab starts again from the top of the page, so they have to work their way back through everything before the change.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) asks that focusable components receive focus in an order that preserves meaning and operability. Its Understanding document's examples include returning focus after a dialog closes: focus that disappears with the content around it breaks the order in the same way. No W3C failure technique names focus that is dropped after an in-page change (the nearest, [F85](https://www.w3.org/WAI/WCAG22/Techniques/failures/F85), is about dialogs and menus that are not next to their trigger in the focus order), so this rule is not a `violation`.

- `likely`: the loss is measured (focus is on the body, or on a removed or hidden element, right after the press and again half a second later), but whether it harms the user is a judgment. A page can still recover a reader's place another way.
- `needs-review` when the press also changed the address (a client-side route change). Moving focus to the new view's heading is one accepted design; announcing the new view is another. It asks: "After pressing …, the address changed from … to … and keyboard focus falls back to the page body. Does the page tell keyboard and screen reader users about the new view another way, for example by announcing it?"

## How it's measured

The state explorer takes the controls it already found on the page as loaded and keeps the plain buttons (native `<button>` or `role="button"`). It leaves out tabs, `<summary>`, links, fields and toggles that open something (`aria-expanded`, `aria-haspopup`, `popovertarget`): where focus goes when an overlay opens and closes is checked by [`keyboard/overlay-focus-not-moved`](../keyboard/overlay-focus-not-moved.md) and [`keyboard/focus-not-returned`](../keyboard/focus-not-returned.md). It also leaves out controls inside a dialog or a fixed-position box already on the page (a modal open on load, a cookie banner, a toast, a chat window): those are overlays, and where focus goes when they close belongs to the overlay checks and the cookie-banner contract planned in #121. It presses one control per accessible name (a list of "Dismiss" buttons is pressed once) and at most 8 per page.

The same safety rules as the rest of the state explorer apply: controls whose name says they delete, remove, pay, buy, place an order, cancel a subscription, reset, transfer or log out (the never-press list every engine shares) are never pressed, submit buttons are left to the form checks, and the [route guard](../../../packages/engines/states/README.md#safety-model) blocks every non-GET request and every navigation away from the page while it presses. That is why a "Delete row" button is never tested: a dismiss, filter, load-more, close or view switch is.

For each control, on a freshly loaded page, it:

1. focuses the control (a control that can't take focus is skipped: keyboard users can't press it either);
2. presses Enter, then waits for the page to settle;
3. checks whether the control is still on the page and shown (the same element: a copy rendered again counts as removed), where focus is, and whether a dialog opened (then it stops: that is the overlay checks' business);
4. if the control is gone and focus is on the body, or on an element that is removed or hidden, waits another 500 ms (pages may move focus late) and checks again.

A control that is still shown after the press is not reported, even when focus left it: the press didn't take the user's place away. Focus that moved to any other shown element is fine wherever it went.

## Evidence

`evidence.data` has where focus ended (`lost`: `body`, `removed` or `hidden`), whether the control was removed or only hidden (`controlRemoved`, `controlShown`), the element that had focus when it is another one (`focusAfter`), and for a route change the address before and after (`urlBefore`, `urlAfter`).

## How to fix

Move focus to a sensible place in the same handler that changes the page:

```js
dismiss.addEventListener('click', () => {
  notice.remove();
  document.getElementById('page-heading').focus(); // <h1 id="page-heading" tabindex="-1">
});

loadMore.addEventListener('click', () => {
  const firstNew = addTasks(nextPage);
  loadMore.remove();
  firstNew.tabIndex = -1;
  firstNew.focus();
});
```

- After removing an item from a list, move focus to the next item (or the previous one, or the list's heading when it is empty).
- After a filter or sort, re-render only the results, so the pressed control keeps focus, and announce the new result in a `role="status"` region.
- After "Load more", move focus to the first new item.
- After a client-side route change, move focus to the new view's main heading (with `tabindex="-1"`).

## Limitations

- Controls with destructive names are never pressed, so focus lost after deleting a row is only found when the delete button has another name.
- A button that stays on the page but turns disabled while it works, and loses focus that way, is not reported.
- Only buttons on the page as loaded are pressed, not controls inside states the explorer opens.
- Dismissing a cookie banner, a toast or another fixed-position box is not tested, even when focus is lost.

## Examples

- Barrier: [`fixtures/site/states/focus-lost-after-change.html`](../../../fixtures/site/states/focus-lost-after-change.html)
- Correct pattern: [`fixtures/site/states/focus-lost-after-change-ok.html`](../../../fixtures/site/states/focus-lost-after-change-ok.html)
