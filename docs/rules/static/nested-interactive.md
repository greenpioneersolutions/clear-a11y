---
axe: nested-interactive
title: Control inside another control
wcag: [4.1.2]
---

# Control inside another control

**Rule:** `static/nested-interactive` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `nested-interactive`)

## What it catches

A control that holds another control that can take focus: a link inside a `<button>`, a "Dismiss" button inside a clickable row with `role="button"`, a close button inside a tab, a checkbox inside a listbox option.

For some roles, ARIA says everything inside is just part of the outer control's look. Assistive technology reads the outer control as one thing and flattens what's inside into its name, so a button inside a button stops being a button. The roles axe checks include `button`, `checkbox`, `radio`, `switch`, `tab`, `option`, `menuitemcheckbox`, `menuitemradio`, `slider`, `scrollbar`, `separator`, `meter`, `progressbar` and `img` (and the native elements that have these roles, such as `<button>`). It reports the outer element when anything inside it is a focusable widget. Giving the inner control `tabindex="-1"` doesn't clear the finding, because the control is still there for a mouse and still lost to a screen reader.

axe asks a person to check (`needs-review`) only in the rare case where it can't read the element's children.

A link (`<a href>`) isn't one of these roles, so a button inside a link isn't reported by this rule. It is still invalid HTML and has the same problem, so fix it the same way.

## Who it affects

Screen reader users. They hear one button, "Sam Lee Your order has shipped Dismiss, button", with no way to tell there are two actions or to reach the inner one. Some screen readers skip the inner control altogether. Keyboard users may land on the inner control with no idea what it belongs to, and pressing Enter or Space on it can set off both actions. Voice control users may not be able to name the inner control.

## How to fix

Put the controls next to each other instead of one inside the other. Each one then gets its own role, name and Tab stop.

```html
<!-- Before: the Dismiss button is inside a row that is itself a button -->
<div class="row" role="button" tabindex="0">
  <strong>Sam Lee</strong> Your order has shipped
  <button type="button">Dismiss</button>
</div>

<!-- After: a link for the row's main action, and the button beside it -->
<li class="message">
  <a href="/messages/42"><strong>Sam Lee</strong> Your order has shipped</a>
  <button type="button" class="dismiss">Dismiss</button>
</li>
```

If the whole card should still be clickable with a mouse, make the link cover the card with CSS (a `::after` on the link, positioned over the card) and give the button a higher `z-index` so it stays on top. The HTML stays flat, and the card still works as one big target.

For tabs with a close button, put the close button outside the `role="tab"` element, or let the Delete key close the selected tab, as the ARIA Authoring Practices tabs pattern suggests.

**React and Vue:** watch for a clickable card component whose `children` include buttons or links, and for a `<Link>` that wraps a `<Button>`. Pass the actions as a separate prop or slot so they render beside the main link, not inside it.

## Correct pattern

A message list. Each message is a list item with a link to open it and a Dismiss button beside the link.

```html
<ul class="messages">
  <li class="message">
    <a href="/messages/42"><strong>Sam Lee</strong> Your order has shipped</a>
    <button type="button" class="dismiss">Dismiss</button>
  </li>
</ul>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/inbox --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/nested-interactive` no longer fires on that element. Then press Tab through the row: each action should get its own stop, and a screen reader should announce each one with its own role.

## Examples

- Barrier: [`fixtures/site/static/nested-interactive.html`](../../../fixtures/site/static/nested-interactive.html) (a Dismiss button inside a message row with `role="button"`)
- Correct pattern: [`fixtures/site/static/nested-interactive-ok.html`](../../../fixtures/site/static/nested-interactive-ok.html) (the code above)

## Further reading

- [axe-core rule `nested-interactive` on Deque University](https://dequeuniversity.com/rules/axe/4.14/nested-interactive)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Children presentational](https://www.w3.org/TR/wai-aria-1.2/#childrenArePresentational) in WAI-ARIA 1.2 (W3C)
- [ACT rule: Element with presentational children has no focusable content](https://www.w3.org/WAI/standards-guidelines/act/rules/307n5z/proposed/) (W3C)
- [Tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) in the ARIA Authoring Practices Guide (W3C)
