---
axe: button-name
title: Button without a name
wcag: [4.1.2]
---

# Button without a name

**Rule:** `static/button-name` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `button-name`)

## What it catches

A `<button>` element with no accessible name (the text a screen reader announces for it), so screen readers and other assistive technology can't say what it does. A button passes when it has text inside it (including the `alt` of an image inside it), an `aria-label`, an `aria-labelledby`, a `title`, or a `<label>` connected to it.

The usual causes are icon-only buttons (close, menu, play, search) whose icon is an SVG marked `aria-hidden`, an icon font or a CSS background; a button whose image has no alt; and a button whose text was meant to come from a script or a translation file that failed to load. Buttons hidden from screen readers (`display: none`, the `hidden` attribute or `aria-hidden="true"`) are skipped. A button that is hidden that way but can still get keyboard focus is a different problem, which axe's `aria-hidden-focus` rule reports.

Other kinds of buttons have their own axe rules: `input-button-name` for `<input type="submit">`, `"button"` and `"reset"`, [`input-image-alt`](input-image-alt.md) for `<input type="image">`, and `aria-command-name` for elements with `role="button"`. axe checks that a button has a name, not that the name says what it does: a button named "icon" or "btn" passes. When several buttons share one name, Clear A11Y's [`voice/ambiguous-name`](../voice/ambiguous-name.md) reports it.

## Who it affects

Screen reader users hear "button" and nothing else, so they have to press it to find out what it does, which may delete something or submit a form. Voice control users can't say the button's name to press it. When a page has several unnamed buttons, there is no way to tell them apart.

## How to fix

Give the button text that says what it does. For an icon-only button, name it with `aria-label` (or with text that is visually hidden) and hide the icon from screen readers with `aria-hidden="true"`.

```html
<!-- Before: the only content is an icon hidden from screen readers -->
<button type="button">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 16 16">…</svg>
</button>

<!-- After -->
<button type="button" aria-label="Close">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 16 16">…</svg>
</button>
```

Also:

- **Name the action, not the icon:** "Close", "Open menu" or "Play video", not "X", "Hamburger" or "Triangle".
- **Visible text beats a hidden name** when there is room, for the same reasons as with links: everyone can read it, and voice control users don't have to guess. [`voice/no-visible-label`](../voice/no-visible-label.md) asks about icon-only buttons whose name isn't a word people would guess.
- **A button with both an icon and text** needs nothing more: hide the icon with `aria-hidden="true"` so it isn't read as well.

**React:** `aria-label` keeps its hyphen in JSX. An icon button component should require a label and put it on the `<button>`:

```jsx
function IconButton({ label, icon, ...props }) {
  return (
    <button type="button" aria-label={label} {...props}>
      <span aria-hidden="true">{icon}</span>
    </button>
  );
}
```

Icon buttons from component libraries usually leave the name to you, so pass `aria-label` to them too. **Vue:** nothing differs; bind the name with `:aria-label` when it comes from a prop.

## Correct pattern

A notice with an icon-only close button named by `aria-label`, and a button with an icon and visible text.

```html
<div class="notice">
  <p>Your trial ends in 3 days.</p>
  <button type="button" aria-label="Close">
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 16 16">
      <path d="M2 2l12 12M14 2L2 14" stroke="currentColor" stroke-width="2" />
    </svg>
  </button>
</div>
<button type="button">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 16 16">
    <path d="M8 2v9M4 7l4 4 4-4M2 14h12" fill="none" stroke="currentColor" stroke-width="2" />
  </svg>
  Download invoice
</button>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/account --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/button-name` no longer fires on that button.

## Examples

- Barrier: [`fixtures/site/static/button-no-name.html`](../../../fixtures/site/static/button-no-name.html) (an icon-only close button with no name)
- Correct pattern: [`fixtures/site/static/button-name-ok.html`](../../../fixtures/site/static/button-name-ok.html) (the code above)

## Further reading

- [axe-core rule `button-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/button-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- Related Clear A11Y rules: [`voice/no-visible-label`](../voice/no-visible-label.md) (icon-only controls with an unusual name), [`voice/ambiguous-name`](../voice/ambiguous-name.md) (several buttons with the same name) and [`link-name`](link-name.md) (links without a name)
