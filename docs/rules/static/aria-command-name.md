---
axe: aria-command-name
title: Custom button, link or menu item without a name
wcag: [4.1.2]
---

# Custom button, link or menu item without a name

**Rule:** `static/aria-command-name` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-command-name`)

## What it catches

An element given `role="button"`, `role="link"` or `role="menuitem"` that has no name. These are custom controls: a `<div>` or `<span>` that a script makes clickable, with a role so that screen readers call it a button, link or menu item. axe accepts a name from any of these:

- text inside the element that screen readers can read;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual cause is an icon-only control: a heart, a share icon or a close cross drawn with an SVG marked `aria-hidden="true"`, an icon font, or a CSS background image, with no label added.

Native elements are left to their own rules: a `<button>` (even with `role="button"`) to [`button-name`](button-name.md), an `<a href>` to [`link-name`](link-name.md), and an `<input type="button">` to [`input-button-name`](input-button-name.md). Elements hidden from screen readers aren't checked.

axe only checks that a name is there. Whether the name says what the control does is for a person to judge. Clear A11Y's [`widgets/custom-control-keyboard`](../widgets/custom-control-keyboard.md) checks that the same controls work with Enter and Space.

## Who it affects

Screen reader users hear "button" or "link" with nothing to say what it does, and have to guess or try it. Voice control users can't say its name to press it, and have to fall back to numbering every control on the page. Braille display users get the role and no name.

## How to fix

Give the control a name. The simplest fix is visible text; for an icon-only control, add an `aria-label`. Better still, use a native `<button>` or `<a href>`, which also handle the keyboard for you.

```html
<!-- Before: the icon is hidden from screen readers, so the button has no name -->
<span class="icon-button" role="button" tabindex="0">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</span>

<!-- After: a name for the custom button -->
<span class="icon-button" role="button" tabindex="0" aria-label="Share this recipe">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</span>

<!-- Better: a native button, which needs no role, tabindex or key handling -->
<button class="icon-button" type="button" aria-label="Share this recipe">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</button>
```

Also:

- **Use a word people would say** for the icon ("Share", "Save", "Close"), so voice control users can guess it.
- **Text drawn with CSS** (`::before` content or a background image) and icon fonts are not reliable names. Put the words in the HTML.
- **A `title` alone** is a weak name: it shows only on mouse hover, so keyboard and touch users never see it.

**React:** JSX writes the attributes the same way (`role`, `aria-label`), with `tabIndex` for `tabindex`. **Vue:** the same as HTML. Icon components that take a `label` prop should set `aria-label` from it.

## Correct pattern

An icon-only custom button named with `aria-label`, with the keys a button needs.

```html
<span id="share" class="icon-button" role="button" tabindex="0" aria-label="Share this recipe">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
    <circle cx="6" cy="12" r="3" fill="currentColor" />
    <circle cx="18" cy="5" r="3" fill="currentColor" />
    <circle cx="18" cy="19" r="3" fill="currentColor" />
    <path d="M8.6 10.7l6.8-4M8.6 13.3l6.8 4" stroke="currentColor" stroke-width="2" />
  </svg>
</span>
<p id="share-status" role="status"></p>
<script>
  const share = document.getElementById('share');
  const shareLink = () => {
    document.getElementById('share-status').textContent = 'Link to this recipe copied.';
  };
  share.addEventListener('click', shareLink);
  share.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    shareLink();
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/recipe --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-command-name` no longer fires on that control.

## Examples

- Barrier: [`fixtures/site/static/role-button-no-name.html`](../../../fixtures/site/static/role-button-no-name.html) (an icon-only `role="button"` with no name)
- Correct pattern: [`fixtures/site/static/aria-command-name-ok.html`](../../../fixtures/site/static/aria-command-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-command-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-command-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [W3C ACT rule 97a4e1: Button has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/97a4e1/)
- [ARIA Authoring Practices: Button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/)
