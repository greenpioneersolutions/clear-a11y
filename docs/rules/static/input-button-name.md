---
axe: input-button-name
title: Input button without a name
wcag: [4.1.2]
---

# Input button without a name

**Rule:** `static/input-button-name` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `input-button-name`)

## What it catches

An `<input type="button">`, `<input type="submit">` or `<input type="reset">` that has no name. An input button has no content of its own: its visible text and its name both come from its `value` attribute. axe accepts a name from any of these:

- a `value` with text in it;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `<label>` around it, or one linked with `for`;
- a `title` attribute.

A submit or reset button with no `value` attribute at all is fine: the browser names it "Submit" or "Reset". An empty `value=""` turns that default off, and an `<input type="button">` has no default at all.

The usual cause is an icon button: a search, clear or close button whose icon is a CSS background image or a separate SVG laid over the input, with the `value` left empty so no text shows. A `value` filled in from data that turned out to be empty is another.

Inputs hidden from screen readers aren't checked. `<button>` elements are [`button-name`](button-name.md), and `<input type="image">` is [`input-image-alt`](input-image-alt.md). axe only checks that a name is there; whether it says what the button does is for a person to judge.

## Who it affects

Screen reader users hear "button" with nothing to say what it does, and have to guess or try it. Voice control users can't say its name to press it. Braille display users get the role and no name.

## How to fix

Put the button's text in `value`. For an icon-only input button, add an `aria-label`, or use a `<button>` element, which can hold the icon and hidden text.

```html
<!-- Before: the clear button shows only an icon, and has no value -->
<input id="clear-search" type="button" class="icon-button" />

<!-- After: visible text in the value -->
<input id="clear-search" type="button" value="Clear search" />

<!-- Or, icon only: a name with aria-label -->
<input id="clear-search" type="button" class="icon-button" aria-label="Clear search" />
```

Also:

- **Don't write `value=""` on a submit or reset button.** Leave `value` out to get the browser's default, or better, write a value that says what happens ("Search", "Send message").
- **Use a word people would say,** so voice control users can guess it.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes `value` and `aria-label` the same way. A controlled button whose `value` comes from props or translations should never render an empty string. **Vue:** the same as HTML; with `:value`, make sure the bound text isn't empty.

## Correct pattern

A search field's clear button, with its text in `value`.

```html
<label for="search">Search the shop</label>
<input id="search" type="search" name="q" />
<input id="clear-search" type="button" value="Clear search" />
<script>
  document.getElementById('clear-search').addEventListener('click', () => {
    const field = document.getElementById('search');
    field.value = '';
    field.focus();
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/shop --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/input-button-name` no longer fires on that button.

## Examples

- Barrier: [`fixtures/site/static/input-button-no-value.html`](../../../fixtures/site/static/input-button-no-value.html) (a search field's icon-only clear button, an `<input type="button">` with no value)
- Correct pattern: [`fixtures/site/static/input-button-name-ok.html`](../../../fixtures/site/static/input-button-name-ok.html) (the code above)

## Further reading

- [axe-core rule `input-button-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/input-button-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [W3C ACT rule 97a4e1: Button has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/97a4e1/)
