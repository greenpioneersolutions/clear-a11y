---
axe: aria-allowed-attr
title: ARIA attribute the element's role doesn't support
wcag: [4.1.2]
---

# ARIA attribute the element's role doesn't support

**Rule:** `static/aria-allowed-attr` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `aria-allowed-attr`)

## What it catches

A real ARIA attribute on an element whose role doesn't support it. A few attributes, such as `aria-label`, `aria-describedby` and `aria-hidden`, work on any element. The rest belong to particular roles: `aria-pressed` to buttons, `aria-checked` to checkboxes, switches and radio buttons, `aria-selected` to tabs and options, `aria-sort` to column headers. On any other role, browsers and screen readers may ignore the attribute, so the state you wrote may never reach assistive technology. axe reports a `violation` for:

- an attribute the role doesn't support, such as `aria-checked` or `aria-selected` on a `<button>` (a button's on/off state is `aria-pressed`), `aria-selected` on a link in a menu (the current page is `aria-current="page"`), `aria-required` on a `<fieldset>`, `aria-sort` on a data cell, or `aria-expanded` on a `<div>` with no role;
- any ARIA attribute on an element that takes none, such as `<meta>`, `<script>` or `<style>`, and anything but `aria-hidden` on `<br>`, `<wbr>` or `<picture>`;
- a value with capital letters on an attribute whose values are case-sensitive (`aria-checked`, `aria-pressed`, `aria-current`, `aria-busy`, `aria-multiline`, `aria-readonly`, `aria-relevant`, `aria-required`, `aria-sort`), such as `aria-pressed="True"`.

axe asks a person to check (`needs-review`) when:

- the element has `aria-grabbed` or `aria-dropeffect`, two drag-and-drop attributes that ARIA has deprecated and screen readers barely support;
- a capitalized value that, in lowercase, is the value browsers fall back to anyway, such as `aria-current="True"` (an `aria-current` value browsers don't recognize counts as `true`), so the result may be what you meant;
- the element isn't an HTML element (a custom element such as `<my-card>`, or an SVG element), has no role and can't be focused, so axe can't tell which attributes it supports.

`aria-required="false"` is never reported, and neither is `aria-multiline="false"` on an editable element. Elements hidden from screen readers aren't checked.

This rule checks where an attribute is used, not its value: a value the attribute doesn't accept is [`aria-valid-attr-value`](aria-valid-attr-value.md), a misspelled attribute name is [`aria-valid-attr`](aria-valid-attr.md), and an `aria-checked` on a native checkbox that disagrees with it is [`aria-conditional-attr`](aria-conditional-attr.md).

## Who it affects

Screen reader users don't get the state you meant to give them. A "Show prices with VAT" button with `aria-checked="true"` can be announced as a plain button, never as on or off, so they can't tell whether the prices include VAT. A menu link with `aria-selected="true"` doesn't say it is the current page. Braille display users get the same missing state.

## How to fix

Use the attribute the role supports, or the role that supports the attribute. For an on/off button, keep the `<button>` and use `aria-pressed`. If the control really is a checkbox or a switch, use a native `<input type="checkbox">` (add `role="switch"` for a switch) and let its checked state speak for itself.

```html
<!-- Before: buttons don't support aria-checked, so the state may be lost -->
<button type="button" aria-checked="false">Show prices with VAT</button>

<!-- After: aria-pressed is a button's on/off state -->
<button type="button" aria-pressed="false">Show prices with VAT</button>
```

Other common swaps:

- **The current page in a menu:** `aria-current="page"` on the link, not `aria-selected`.
- **A required group of radio buttons:** `role="radiogroup"` with `aria-required="true"`, or `required` on the radio inputs, not `aria-required` on a `<fieldset>`.
- **A sorted table column:** `aria-sort` on the column header (`<th>`), not on the data cells.
- **An element that opens and closes something:** put `aria-expanded` on the `<button>` that does it, not on a `<div>`.
- **Write values in lowercase,** as ARIA defines them: `"true"`, `"false"`, `"mixed"`, `"page"`.

**React:** JSX writes `aria-*` attributes the same way; pass a boolean such as `aria-pressed={on}` and React writes `"true"` or `"false"` in lowercase. **Vue:** the same as HTML; `:aria-pressed="on"` writes lowercase too.

## Correct pattern

A toggle button whose script writes `aria-pressed`, the state buttons support. A thicker border shows the pressed state, so it isn't shown by colour alone.

```html
<p>
  <button type="button" id="vat-toggle" class="toggle" aria-pressed="false">
    Show prices with VAT
  </button>
</p>
<script>
  const vat = document.getElementById('vat-toggle');
  vat.addEventListener('click', () => {
    const on = vat.getAttribute('aria-pressed') !== 'true';
    vat.setAttribute('aria-pressed', String(on));
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/prices --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-allowed-attr` no longer fires on that element. If a script sets the attribute, scan again after using the control as well.

## Examples

- Barrier: [`fixtures/site/static/button-aria-checked.html`](../../../fixtures/site/static/button-aria-checked.html) (a "Show prices with VAT" button with `aria-checked`)
- Correct pattern: [`fixtures/site/static/aria-allowed-attr-ok.html`](../../../fixtures/site/static/aria-allowed-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-allowed-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-allowed-attr)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Definitions of roles](https://www.w3.org/TR/wai-aria-1.2/#role_definitions) in WAI-ARIA 1.2 (W3C), which lists the states and properties each role supports
- [ARIA in HTML](https://www.w3.org/TR/html-aria/) (W3C), which lists the ARIA attributes each HTML element may have
