---
id: keyboard/window-opened-on-load
title: A new window opens when the page loads
engine: engine-keyboard
wcag: [3.2.1]
tier: likely
---

# A new window opens when the page loads

**Rule:** `keyboard/window-opened-on-load` · **WCAG:** 3.2.1 · **Tier:** `likely` · **Engine:** `engine-keyboard`

## What it catches

A page that opens a new window or tab by itself while it loads, before the user has done anything: a sale popup, a chat window, a "please also see" tab. WCAG lists this as failure F52.

The finding is on the page as a whole (`html`) and lists the windows the page asked for in `evidence.data.windows`.

A cookie banner, a dialog or any other overlay drawn inside the page is not a new window, so this rule doesn't report it. Those are checked for focus order (2.4.3) and name, role and value (4.1.2) by other rules.

## Who it affects

Screen reader users, screen magnifier users and people with cognitive disabilities. A screen reader starts reading the new window, and the user may not realise they are no longer on the page they asked for. With magnification only part of the screen is visible, so the switch is easy to miss. The Back button does nothing in the new window, so getting back to the page is confusing.

## How it's measured

In the default state, as its last check, engine-keyboard loads the page once more with a recorder installed before the page's own scripts (`page.addInitScript`):

- In the top document, `window.open()` is logged and answered with `null`, as a popup blocker would, so no window opens and no request is sent for it.
- A window that opens another way (a `target="_blank"` link or form that a script clicks or submits, or `window.open()` inside a frame) is seen through Playwright's `popup` event and closed at once.

Anything the page asks for from the start of the load until 750 ms after the `load` event counts. The check runs only when at least 15% of the page time limit is left; otherwise the page view is listed in `incompletePages` with reason `time-budget` for this rule.

The rule is `likely`, not `violation`: a `window.open()` call that the recorder answered with `null` is a request, and a real browser's popup blocker may stop it, so it is not proof that a user saw a window.

## How to fix

Don't open windows when a page loads. Show the content in the page instead, or open it only when the user activates a link or button that says it opens a new window.

```html
<!-- Before: a sale window opens by itself a moment after the page loads -->
<script>
  window.addEventListener('load', () => window.open('/sale', 'sale', 'width=480,height=600'));
</script>

<!-- After: the sale is in the page; its details open only when the user asks -->
<p class="sale">
  Spring sale: 20% off all trail shoes.
  <a href="/sale" target="_blank" rel="noopener">Sale details (opens in a new window)</a>
</p>
```

## WCAG

[SC 3.2.1 On Focus](https://www.w3.org/WAI/WCAG22/Understanding/on-focus.html) (A). [F52](https://www.w3.org/WAI/WCAG22/Techniques/failures/F52) describes opening a new window as soon as a new page is loaded as a failure of 3.2.1 (and of 3.2.5 at level AAA). Moving focus onto a component that opens a window is reported by [`keyboard/context-change-on-focus`](context-change-on-focus.md).

## Examples

- Barrier: [`fixtures/site/keyboard/window-opened-on-load.html`](../../../fixtures/site/keyboard/window-opened-on-load.html) (a sale window opens 200 ms after the page loads)
- Correct pattern: [`fixtures/site/keyboard/window-opened-on-load-ok.html`](../../../fixtures/site/keyboard/window-opened-on-load-ok.html) (the sale is in the page; its details open only from a link that says so)
