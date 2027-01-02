---
id: keyboard/hover-link-unreachable
title: Links shown on hover can't be reached by keyboard
engine: engine-keyboard
wcag: [2.1.1]
tier: likely
---

# Links shown on hover can't be reached by keyboard

**Rule:** `keyboard/hover-link-unreachable` · **WCAG:** 2.1.1 · **Tier:** `likely` · **Engine:** `engine-keyboard` (with `engine-states`, joined by the runner)

## What it catches

A drop-down submenu, or any other group of links, that appears when the mouse pointer rests on an element but that the keyboard never gets to. The classic case is a navigation bar whose submenus open with a CSS `:hover` rule only: Tab goes from one top-level item to the next and skips every submenu link, and no key opens the submenu.

## Who it affects

Keyboard-only users, switch users and many voice control and screen reader users can't open those links at all. If the top-level link goes to a page that lists them, they get there the long way; if not, the pages are out of reach.

## WCAG and tier

[2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires all functionality to be operable through a keyboard. The tier is `likely`, not `violation`: the key presses prove the links can't be reached from their trigger, but the same pages may be reachable another way the check can't see, such as a link on the top-level page.

## How to fix

Let the keyboard open the submenu too. The most robust fix is a disclosure button ([ARIA Authoring Practices disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/)):

```html
<!-- Before: opens only on hover -->
<li class="has-sub">
  <a href="/services/">Services</a>
  <ul class="sub">
    …
  </ul>
</li>
<style>
  .has-sub > .sub {
    display: none;
  }
  .has-sub:hover > .sub {
    display: block;
  }
</style>

<!-- After: a button opens it with Enter or Space, and hover still works -->
<li class="has-sub">
  <a href="/services/">Services</a>
  <button type="button" aria-expanded="false" aria-controls="sub-services">
    <span class="visually-hidden">Services submenu</span>
  </button>
  <ul class="sub" id="sub-services" hidden>
    …
  </ul>
</li>
```

Toggle `hidden` and `aria-expanded` together when the button is pressed, and close the submenu with Escape. At the very least, show the submenu while focus is inside the item, so Tab walks into it:

```css
.has-sub:hover > .sub,
.has-sub:focus-within > .sub {
  display: block;
}
```

## How it's detected

Two engines each do half, and the runner joins them, because engines never import each other ([decision](../../decisions/2026-12-19-shared-hover-trigger-discovery.md)):

1. **Triggers** come from the shared discovery in `@clear-a11y/browser` (`findHoverTriggers`): stylesheet rules that show something on `:hover` (`nav li:hover > ul { display: block }`) where that something is hidden now, and navigation list items whose own nested list of links is hidden (menus opened by script). At most 8 per page and viewport.
2. **engine-states** moves the real mouse onto each trigger and records the links that became visible.
3. **engine-keyboard**, on the same fresh page with the pointer moved away, starts where keyboard users would: the trigger if Tab stops on it, the link or button around it, or the first control inside it. It presses Tab, then Enter, Space, Down Arrow and Right Arrow, each followed by Tab presses (the number of links plus 3, at most 25). A link counts as reached when focus lands on it, or when a key press opened the menu so the link is now in the Tab order.

Left out, so they are never reported:

- Links Tab already stops on while the menu looks closed (a menu hidden with `opacity: 0` or clipping is in the Tab order; whether focus on it is visible is a [2.4.7](focus-not-visible.md) question).
- Links whose address another visible, Tab-reachable link on the page also opens (a footer or the top-level page's own list).

Enter is not pressed on a top-level link to another page (it would follow the link), and neither Enter nor Space on a submit button. If a key press leaves the page anyway, the page is reloaded.

While the keys are pressed, requests other than GET and HEAD are stopped and `window.open` is replaced so a press can't open a window. A page whose script declares its own global `function open()` (an ARIA Authoring Practices menu button that calls `open(0)`) keeps it: the stub goes in before the page's scripts run, so the page's declaration replaces it, and after load `window.open` is replaced only while it is still the browser's own. Otherwise the page's own handlers would call the stub, the keys would seem to do nothing, and reachable links would be reported.

The check runs in each page's default state, when both the `keyboard` and `states` engines are on. It first looks for triggers on the page already loaded for the other engines, without moving the pointer, and only loads the page again to hover and press keys when it finds one, so pages without hover menus cost a few milliseconds.

It has its own time budget per page: a quarter of `timeoutMs`, at most 20 seconds (hovering may use 40% of it, the keyboard half the rest). When the budget runs out before every trigger was hovered or every link was tried, the rule is reported as not fully checked for that page ([ADR 0026](../../adr/0026-run-analytics-v2.md)) instead of guessing; links not tried yet are never reported.

## Limitations

- Only links are checked, not buttons or form fields that appear on hover.
- Triggers styled from cross-origin stylesheets, and hover menus driven by script outside navigation lists (a `mouseenter` listener on a card), aren't found yet (see #211).
- Up to 8 triggers per page and viewport are hovered, in document order.
- APG menus and menubars (`role="menu"`) are checked for their full keyboard contract by [`widgets/menu-keyboard`](../widgets/menu-keyboard.md).

## Examples

- Barrier: [`fixtures/site/keyboard/hover-link-unreachable.html`](../../../fixtures/site/keyboard/hover-link-unreachable.html)
- Correct patterns: [`hover-link-unreachable-ok.html`](../../../fixtures/site/keyboard/hover-link-unreachable-ok.html) (disclosure button), [`hover-link-unreachable-focus-within-ok.html`](../../../fixtures/site/keyboard/hover-link-unreachable-focus-within-ok.html) (`:focus-within`), [`hover-link-unreachable-page-open-ok.html`](../../../fixtures/site/keyboard/hover-link-unreachable-page-open-ok.html) (a disclosure button whose handler calls the page's own global `open()`)
