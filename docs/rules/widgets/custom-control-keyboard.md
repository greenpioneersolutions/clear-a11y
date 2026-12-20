---
id: widgets/custom-control-keyboard
title: Custom controls work with Enter and Space, not only a click
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Custom controls work with Enter and Space, not only a click

**Rule:** `widgets/custom-control-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` or `needs-review` · **Engine:** `engine-widgets`

## What it catches

Controls built from elements that have no keyboard behaviour of their own. The engine tests elements that can take focus with Tab and are one of these:

- a non-native element with `role="button"`, `"link"`, `"checkbox"`, `"switch"`, `"tab"` or `"menuitem"` (for example `<div role="button" tabindex="0">`), outside the composite widgets that have their own contracts (tab lists, menus, listboxes, grids, trees, radio groups);
- a link given a control role, such as `<a href="next.html" role="button">`;
- a focusable element with no role that looks clickable: a pointer cursor or an `onclick` attribute.

For each one, on a fresh load of the page every time, it clicks the element, presses Enter on it and presses Space on it, and compares what each action changed: the text on the page, elements shown or hidden, the control's ARIA state (`aria-pressed`, `aria-checked`, `aria-selected`...), the address, focus, or a move to another page. Focus and the mouse are put on the control before the first reading, so focus and hover styles don't count as changes. Nothing is reported when the click changes nothing, or when the page changes on its own (a carousel, a clock).

Controls with `aria-expanded` or a menu popup are left to `widgets/disclosure-keyboard` and `widgets/menu-keyboard`. Elements that can't take focus at all are left to [`keyboard/click-not-focusable`](../keyboard/click-not-focusable.md), and a focusable element with no role is also reported by [`at/role-missing`](../at/role-missing.md) (4.1.2): this rule only reports that the keys do nothing.

The engine never clicks controls whose names say they delete, pay or sign out. While it tests, requests other than GET and HEAD are blocked, navigations to another page are stopped, `window.open` does nothing, and cookies and storage are put back afterwards.

## Who it affects

Keyboard-only users, switch users and many screen reader and voice control users. A screen reader announces "Notify me, button", so people press Enter or Space and nothing happens. WebAIM's Million report counts close to five custom `role="button"` elements per home page, and the number is growing.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) (failure [F54](https://www.w3.org/WAI/WCAG22/Techniques/failures/F54)): a click changes the page but neither Enter nor Space does.
- `needs-review`, WCAG 2.1.1 and [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): the control works from the keyboard, but not with the key its role promises. A button, tab or menu item that answers only one of Enter and Space; a custom link that ignores Enter; a custom checkbox or switch that ignores Space. The GDS test "Link with a role=button does not work with space bar" is this case. 2.1.1 is met because one key works, so a person decides whether the missing key matters.

## How to fix

Use the native element: `<button>` for actions, `<a href>` to go somewhere, `<input type="checkbox">` to check. They handle the keys for you.

```html
<button type="button" id="notify">Notify me when size 42 is back</button>
```

If the element must stay custom, handle the keys in the same place as the click:

```html
<span id="notify" role="button" tabindex="0">Notify me when size 42 is back</span>
<script>
  const notify = document.getElementById('notify');
  notify.addEventListener('click', subscribe);
  notify.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); // Space must not scroll the page
      subscribe();
    }
  });
</script>
```

A link styled as a button should either be a `<button>` (if it does something) or drop `role="button"` (if it goes somewhere). See the APG [button](https://www.w3.org/WAI/ARIA/apg/patterns/button/) and [switch](https://www.w3.org/WAI/ARIA/apg/patterns/switch/) patterns.

## Examples

- Barrier: [`fixtures/site/widgets/custom-control-keyboard.html`](../../../fixtures/site/widgets/custom-control-keyboard.html) (a `div role="button"` and a focusable `div` that only listen for clicks, a switch without Space, a link with `role="button"` without Space), and [`fixtures/site/retest/after.html`](../../../fixtures/site/retest/after.html) (`#notify`, `#share`)
- Correct pattern: [`fixtures/site/widgets/custom-control-keyboard-ok.html`](../../../fixtures/site/widgets/custom-control-keyboard-ok.html)
