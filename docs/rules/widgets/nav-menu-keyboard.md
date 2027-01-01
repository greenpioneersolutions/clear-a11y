---
id: widgets/nav-menu-keyboard
title: Navigation menus open and reach their links with the keyboard
engine: engine-widgets
wcag: [2.1.1, 2.4.3]
tier: violation
---

# Navigation menus open and reach their links with the keyboard

**Rule:** `widgets/nav-menu-keyboard` · **WCAG:** 2.1.1, 2.4.3 · **Tier:** `violation` or `likely` · **Engine:** `engine-widgets`

## What it catches

Fly-out submenus in a site's main navigation that the keyboard can open but not use. The classic audit finding is "only the top-level items receive focus": a button or link opens the submenu, and then Tab skips every link in it.

The engine looks for a trigger inside `<nav>` or `role="navigation"`: a button or link with `aria-expanded` or `aria-haspopup`. Its submenu is the `aria-controls` target, the next element, or a list in the same `<li>`. The submenu must be hidden at load and hold at least two links. Submenus with `role="menu"` are tested by [`widgets/menu-keyboard`](menu-keyboard.md) instead.

For each submenu, on a fresh page each time:

1. **Opening.** The engine focuses the trigger and presses Enter, then Space, then (if neither opened it) Down Arrow. A submenu that opens as soon as the trigger takes focus counts as opened too.
2. **Walking in.** It opens the submenu the same way, then presses Tab, and records which of the submenu's links take focus while they are shown. It also notes whether the submenu closed on the way. If Tab missed links, it tries Down Arrow too.
3. **Closing.** It opens the submenu again, moves focus to the first link it reached, presses Escape, and checks where focus went.

The same run repeats the disclosure checks of [`widgets/disclosure-keyboard`](disclosure-keyboard.md) on the trigger, with the submenu as the region: a submenu that only a click opens, and `aria-expanded` that disagrees with what is shown. A link trigger that opens with Enter but not Space behaves as links do, so it isn't asked about.

While the engine tests, requests other than GET are blocked, navigations to another page are stopped (a trigger is often a link to a section page), and cookies and storage are put back.

## Who it affects

Keyboard-only and switch users can open the submenu but can't follow any link in it. If the top-level page doesn't list the same links, those pages are out of reach. Screen magnifier users who lose focus after Escape have to find their place again from the top of the page.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): a key opens the submenu, but some of its links can't be reached. Either they are out of the Tab sequence (`tabindex="-1"`) and Down Arrow doesn't move to them, or the submenu closes before focus gets to them (for example, it closes when the trigger loses focus). Both are measured key presses, so the result is certain.
- `likely`, WCAG 2.1.1: the links are in the Tab sequence and the submenu stays open, but Tab didn't reach them within a few presses. They may come much later in the Tab order, for example when the submenu is placed at the end of the page.
- `likely`, WCAG [2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html): Escape closes the submenu but leaves focus on the page itself, or on a link that is now hidden.

Not reported here, so nothing is reported twice:

- a submenu that opens only on hover: [`keyboard/hover-link-unreachable`](../keyboard/hover-link-unreachable.md);
- links of a closed submenu that are still in the Tab order: [`keyboard/focus-invisible-run`](../keyboard/focus-invisible-run.md);
- Escape that leaves a submenu drawn over the page open: [`keyboard/escape-does-not-close`](../keyboard/escape-does-not-close.md).

## How to fix

Follow the ARIA Authoring Practices [disclosure navigation menu](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/). Use a native button to open the submenu, and put the submenu right after it in the DOM so Tab moves into its links. Keep the submenu open while focus is inside it. On Escape, close it and move focus back to the button:

```html
<li>
  <button type="button" aria-expanded="false" aria-controls="shop-menu">Shop</button>
  <ul id="shop-menu" hidden>
    <li><a href="/shop/tents/">Tents</a></li>
    <li><a href="/shop/packs/">Backpacks</a></li>
  </ul>
</li>
<script>
  const item = button.parentElement;
  const setOpen = (open) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.addEventListener('click', () => setOpen(menu.hidden));
  item.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || menu.hidden) return;
    setOpen(false);
    button.focus();
  });
  // Close when focus leaves the whole item, not when it leaves the button.
  item.addEventListener('focusout', (event) => {
    if (!item.contains(event.relatedTarget)) setOpen(false);
  });
</script>
```

Don't give submenu links `tabindex="-1"` unless arrow keys really move between them. Site navigation doesn't need the `menu` role. If you use `role="menubar"` and `role="menu"`, the full menu keyboard pattern applies.

## Examples

- Barrier: [`fixtures/site/widgets/nav-menu-keyboard.html`](../../../fixtures/site/widgets/nav-menu-keyboard.html): links out of the Tab sequence, a submenu that closes when its link loses focus, and Escape that drops focus.
- Correct pattern: [`fixtures/site/widgets/nav-menu-keyboard-ok.html`](../../../fixtures/site/widgets/nav-menu-keyboard-ok.html) and [`fixtures/site/keyboard/hover-link-unreachable-ok.html`](../../../fixtures/site/keyboard/hover-link-unreachable-ok.html)
