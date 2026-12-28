---
axe: aria-toggle-field-name
title: Custom checkbox, radio or switch without a name
wcag: [4.1.2]
---

# Custom checkbox, radio or switch without a name

**Rule:** `static/aria-toggle-field-name` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when the control has a name but a `<label>` around it says something else · **Engine:** `engine-static` (axe-core rule `aria-toggle-field-name`)

## What it catches

An element given `role="checkbox"`, `role="radio"`, `role="switch"`, `role="option"`, `role="menuitemcheckbox"` or `role="menuitemradio"` that has no name. These are custom controls you can turn on and off or pick: a `<div>` or `<span>` drawn as a toggle switch, a styled checkbox, a radio card or an option in a custom list. axe accepts a name from any of these:

- text inside the element that screen readers can read;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual cause is a switch drawn with CSS next to a line of text, where the text looks like its label but nothing links the two. A `<label>` element doesn't help here: it only names native form fields, so `<label for="dark-mode">` has no effect on a `<div id="dark-mode" role="switch">`.

When the control does have a name, axe also looks for a `<label>` wrapped around it or pointing at it with `for`. If that label's text isn't part of the name, the finding is `needs-review`: a person checks whether the name and the label say the same thing.

Native elements are left to their own rules: an `<input type="checkbox">` or `<input type="radio">` (even with `role="switch"`) to [`label`](label.md), a `<button role="switch">` to [`button-name`](button-name.md), and an `<a href>` with one of these roles to [`link-name`](link-name.md). Elements hidden from screen readers aren't checked. axe only checks that a name is there; whether it says what the control turns on is for a person to judge. A control with no `aria-checked` is [`aria-required-attr`](aria-required-attr.md).

## Who it affects

Screen reader users hear "switch, off" or "checkbox, not checked" with nothing to say what it controls, so they can't tell which setting they are changing. Voice control users can't say its name to turn it on. Braille display users get the role and the state, and no name.

## How to fix

Link the control to the text next to it with `aria-labelledby`, or give it an `aria-label` when there is no visible text. Better still, use a native `<input type="checkbox">` with a `<label>`: the label names it, and clicking the label works too.

```html
<!-- Before: the text beside the switch isn't linked to it -->
<span>Email me about new orders</span>
<div class="switch" role="switch" aria-checked="false" tabindex="0"></div>

<!-- After: the switch takes its name from the text -->
<span id="orders-label">Email me about new orders</span>
<div
  class="switch"
  role="switch"
  aria-checked="false"
  aria-labelledby="orders-label"
  tabindex="0"
></div>

<!-- Better: a native checkbox shown as a switch, named by its label -->
<input id="orders" type="checkbox" role="switch" />
<label for="orders">Email me about new orders</label>
```

Also:

- **Use the visible text as the name,** not a different phrase in `aria-label`, so voice control users can say what they see.
- **Each option in a group needs its own name.** A radio card or an option in a list is named by the text inside it; make sure that text isn't hidden with `aria-hidden`.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes `aria-labelledby` and `aria-label` the same way, with `tabIndex` for `tabindex`. A switch component that takes a `label` prop should render it as text and point `aria-labelledby` at it. **Vue:** the same as HTML.

## Correct pattern

A custom switch named by the text beside it, with the keys a switch needs.

```html
<div class="setting">
  <span id="orders-label">Email me about new orders</span>
  <div
    id="orders-switch"
    class="switch"
    role="switch"
    aria-checked="false"
    aria-labelledby="orders-label"
    tabindex="0"
  ></div>
</div>
<script>
  const orders = document.getElementById('orders-switch');
  const flip = () => {
    orders.setAttribute('aria-checked', String(orders.getAttribute('aria-checked') !== 'true'));
  };
  orders.addEventListener('click', flip);
  orders.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    flip();
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/settings --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-toggle-field-name` no longer fires on that control.

## Examples

- Barrier: [`fixtures/site/static/switch-no-name.html`](../../../fixtures/site/static/switch-no-name.html) (a custom switch next to text that isn't linked to it)
- Correct pattern: [`fixtures/site/static/aria-toggle-field-name-ok.html`](../../../fixtures/site/static/aria-toggle-field-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-toggle-field-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-toggle-field-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [W3C ACT rule e086e5: Form field has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/e086e5/)
- [ARIA Authoring Practices: Switch pattern](https://www.w3.org/WAI/ARIA/apg/patterns/switch/)
