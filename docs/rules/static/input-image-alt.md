---
axe: input-image-alt
title: Image button without alt text
wcag: [1.1.1, 4.1.2]
---

# Image button without alt text

**Rule:** `static/input-image-alt` · **WCAG:** 1.1.1, 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `input-image-alt`)

## What it catches

An `<input type="image">`, a button that submits a form and shows a picture, with no text alternative. It passes when it has an `alt` with text in it, an `aria-label`, an `aria-labelledby`, a `title` or a connected `<label>`. Unlike a plain `<img>`, an empty `alt=""` fails here: the picture is the button, so it can't be decoration.

The usual causes are older forms with a graphic "Search" or "Go" button, and templates where the image button's `alt` was left out or left empty.

The alt text of an image button names the action ("Search"), not the picture ("Magnifying glass"). axe can't tell the difference, so check the wording yourself.

## Who it affects

Screen reader users hear a generic name that the browser fills in, such as "Submit", which doesn't say what the button does. Voice control users can't guess what to say to press it. When the image doesn't load, the browser shows the alt text in its place, so with no alt the button shows a broken image or the same generic text.

## How to fix

Add an `alt` attribute that says what the button does. Or replace the image input with a `<button>`, which is easier to style and to label.

```html
<!-- Before -->
<input type="image" src="/icons/search.svg" />

<!-- After -->
<input type="image" src="/icons/search.svg" alt="Search" />

<!-- Or a button, with the icon hidden and visible text -->
<button type="submit"><img src="/icons/search.svg" alt="" /> Search</button>
```

**React and Vue:** nothing differs; `alt` is the same attribute. If the text comes from data, make sure it isn't empty: an empty or missing value fails the rule.

## Correct pattern

A search form whose image button has alt text naming the action.

```html
<form action="/search" role="search">
  <label for="site-search">Search the shop</label>
  <input id="site-search" name="q" type="search" />
  <input type="image" src="/_assets/search-icon.svg" alt="Search" width="32" height="32" />
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/search --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/input-image-alt` no longer fires on that button.

## Examples

- Barrier: [`fixtures/site/static/image-button-no-alt.html`](../../../fixtures/site/static/image-button-no-alt.html) (a search image button with no alt)
- Correct pattern: [`fixtures/site/static/input-image-alt-ok.html`](../../../fixtures/site/static/input-image-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `input-image-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/input-image-alt)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- Related pages: [`image-alt`](image-alt.md) (images) and [`button-name`](button-name.md) (buttons)
