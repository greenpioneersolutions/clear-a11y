---
id: keyboard/focus-order-opened-content
title: Opened menu or panel is far from its control in the Tab order
engine: engine-keyboard
wcag: [2.4.3]
tier: likely
---

# Opened menu or panel is far from its control in the Tab order

**Rule:** `keyboard/focus-order-opened-content` · **WCAG:** 2.4.3 · **Tier:** `likely` · **Engine:** `engine-keyboard`

## What it catches

A button opens a menu, popover or panel and leaves focus on the button, but the new content sits somewhere else in the HTML. Often a script adds it at the end of `<body>` and positions it under the button. On screen the menu is right there; in the Tab order it comes after the rest of the page, or before the button. This is failure [F85](https://www.w3.org/WAI/WCAG22/Techniques/failures/F85).

## Who it affects

Keyboard-only and switch users open the menu and press Tab, and focus goes to other links on the page instead of into the menu. They have to Tab through unrelated parts of the page, or all the way round it, to reach what they just opened, and the menu may close on the way. Screen magnifier users see focus move away from the menu they opened.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) requires that focusable components receive focus in an order that preserves meaning and operability. The Understanding document names F85, menus and dialogs not placed next to their trigger in the sequential navigation order, as a failure. The sufficient technique is to put the content right after the trigger in the HTML ([SCR26](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR26)) or move focus into it when it opens.

The tier is `likely` when three or more other stops come before the content, or Tab never reaches it in 12 presses, or leaves the page first. It is `needs-review` when one or two stops come first: the other buttons of a toolbar before the panel they share can be fine, so a person answers whether those stops belong with the control. It is never `violation`: the order is measured, but whether the detour breaks meaning is a judgment.

Dialogs aren't checked here: a dialog should take focus when it opens, which [`keyboard/overlay-focus-not-moved`](overlay-focus-not-moved.md) checks.

## How to fix

Put the menu in the HTML right after the button that opens it. Position it with CSS from there.

```html
<li class="has-menu">
  <button type="button" aria-expanded="false" aria-controls="shop-menu">Shop</button>
  <ul id="shop-menu" hidden>
    <li><a href="/breads">Breads</a></li>
    <li><a href="/cakes">Cakes</a></li>
  </ul>
</li>
<style>
  .has-menu {
    position: relative;
  }
  #shop-menu {
    position: absolute;
    top: 100%;
    left: 0;
  }
</style>
```

If the content must live elsewhere (a portal that escapes `overflow: hidden`), move focus into it when it opens, keep Tab moving through it in order, and put focus back on the button when it closes.

## How it's detected

The check runs in the `menu`, `popover`, `disclosure` and `accordion` states the state explorer opens (`ctx.stateMeta`), before the other checks of the state:

1. Only a control that says it opens something is checked: `aria-expanded="true"`, `aria-controls`, `aria-haspopup` or `popovertarget`. Content that appeared for another reason, such as a bar shown when the page scrolls, was not opened by the control. The content is what the control names (`aria-controls`, `popovertarget`) when that is showing, else the state explorer's revealed content (`stateMeta.contentSelectors`). Live regions (toasts, status messages) are left out. Nothing is checked when no content is left, it holds the trigger (a `<details>` element), it holds nothing Tab can reach, or it already has focus: the page moved focus into it when it opened.
2. The engine focuses the trigger and presses Tab, up to 12 times, until focus is in the content, leaves the page, or the content closes. Presses are 50 ms apart, so a focus guard that forwards focus into a portal has done so before each read.
3. `stopsUntilContent` counts the distinct stops outside the content before focus reached it, and `detectFocusOrderOpenedContent` sets the tier.

The finding is on the content. `evidence.focusPath` is the trigger, the stops Tab went through, and the first stop in the content when it was reached. `evidence.data` holds `failure: "F85"`, `kind`, `trigger`, `content`, `outcome` (`reached`, `not-reached` or `left-page`), `stopsBefore` and `presses`.

When the presses went further than the first stop, or the content closed, the engine reloads the page and replays the state before the other checks, so they see the state as it opened.

## Limitations

- Only content the state explorer opens is checked, from a control that says it opens something. A plain link that shows a mega menu on hover, with no `aria-expanded`, isn't checked, and neither is content that a hover opened and the mouse move before the check closes.
- Content that closes as soon as focus leaves the trigger is not reported: it is reached another way (arrow keys in an ARIA menu) or not at all, which the widget contracts in engine-widgets check.
- Tab panels are not checked: in the ARIA tabs pattern, Tab from the tab list goes to the panel, and a panel far from its tabs is not covered yet.
- Dialogs are left to `keyboard/overlay-focus-not-moved`. A non-modal dialog right after its trigger that doesn't take focus is still reported by that rule.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-order-opened-content.html`](../../../fixtures/site/keyboard/focus-order-opened-content.html) (the Shop menu sits at the end of the page)
- Correct pattern: [`fixtures/site/keyboard/focus-order-opened-content-ok.html`](../../../fixtures/site/keyboard/focus-order-opened-content-ok.html) (the menu right after its button)
