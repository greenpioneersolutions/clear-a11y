---
axe: aria-conditional-attr
title: ARIA attribute used where its role doesn't allow it
wcag: [4.1.2]
---

# ARIA attribute used where its role doesn't allow it

**Rule:** `static/aria-conditional-attr` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-conditional-attr`)

## What it catches

An ARIA attribute that a role supports only in some places, used in a place where it doesn't belong. axe checks two cases:

- **A native checkbox or radio button with an `aria-checked` that disagrees with it.** An `<input type="checkbox">` or `<input type="radio">` already tells the browser whether it is checked, so `aria-checked` isn't needed there. When the two disagree, axe reports it: `aria-checked="false"` on a ticked box, `aria-checked="true"` on an empty one, or `aria-checked="mixed"` on a checkbox that isn't set to the in-between state. The usual cause is a template that writes `aria-checked` once and never updates it when the user clicks, or a "select all" checkbox given `aria-checked="mixed"` instead of the `indeterminate` property.
- **A table row with tree attributes.** `aria-expanded`, `aria-level`, `aria-posinset` and `aria-setsize` on a row work only in a `role="treegrid"`. On a row of a `<table>`, a `role="table"` or a `role="grid"`, they aren't allowed. The usual cause is a table whose rows open to show more detail.

An `aria-checked` that matches the checkbox's real state isn't reported. Elements hidden from screen readers aren't checked. An attribute that a role never supports is [`aria-allowed-attr`](aria-allowed-attr.md).

## Who it affects

Screen reader users can hear the wrong state. Which state they hear, the real one or the `aria-checked` one, depends on the browser and the screen reader, so a box that is ticked can be announced as "not checked". People who rely on that announcement may submit a form with a setting they didn't want, or tick the box again and clear it. For table rows, the tree attributes may be ignored or misread, so a row that opens may say nothing about being open or closed.

## How to fix

On a native checkbox or radio button, remove `aria-checked` and let the `checked` attribute (and the user's clicks) carry the state. For an in-between "select all" checkbox, set the `indeterminate` property from script.

```html
<!-- Before: the box is ticked, but aria-checked says it isn't -->
<input id="remember" type="checkbox" checked aria-checked="false" />
<label for="remember">Keep me signed in</label>

<!-- After: the checkbox reports its own state -->
<input id="remember" type="checkbox" checked />
<label for="remember">Keep me signed in</label>
```

```js
// A "select all" box in the in-between state, set from script
document.getElementById('select-all').indeterminate = true;
```

For table rows that open and close, put `aria-expanded` on a `<button>` inside the row that opens the detail, not on the row. Use `role="treegrid"` only when the rows really form a tree that people move through with the arrow keys.

**React:** use `checked` and `onChange` on the input, and don't add `aria-checked`. Set `indeterminate` through a ref: `ref={(el) => el && (el.indeterminate = some)}`. **Vue:** the same as HTML, with `v-model` for the checked state.

## Correct pattern

A native checkbox, ticked by default, with no `aria-checked`. Clicking it changes the state the browser reports.

```html
<p>
  <input id="remember" type="checkbox" checked />
  <label for="remember">Keep me signed in</label>
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/sign-in --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-conditional-attr` no longer fires on that element. If you kept `aria-checked` and update it from script, scan again after clicking the checkbox too: the two must still agree.

## Examples

- Barrier: [`fixtures/site/static/checkbox-aria-checked-mismatch.html`](../../../fixtures/site/static/checkbox-aria-checked-mismatch.html) (a ticked "Keep me signed in" checkbox with `aria-checked="false"`)
- Correct pattern: [`fixtures/site/static/aria-conditional-attr-ok.html`](../../../fixtures/site/static/aria-conditional-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-conditional-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-conditional-attr)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [ARIA in HTML](https://www.w3.org/TR/html-aria/#el-input-checkbox) (W3C), on ARIA attributes for checkboxes
- [ARIA Authoring Practices: Treegrid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/treegrid/)
