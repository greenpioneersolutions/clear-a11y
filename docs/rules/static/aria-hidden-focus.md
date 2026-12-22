---
axe: aria-hidden-focus
title: Hidden content that keyboard focus can still reach
wcag: [4.1.2]
---

# Hidden content that keyboard focus can still reach

**Rule:** `static/aria-hidden-focus` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `aria-hidden-focus`)

## What it catches

An element with `aria-hidden="true"` that is itself in the Tab order, or holds something that is: a link, a button, a form field or anything with `tabindex="0"`. `aria-hidden` removes content from what screen readers and other assistive technology get, but it does nothing to the keyboard. Tab still stops there.

Common causes:

- a product image link that repeats the product name link next to it, hidden so screen readers don't hear the link twice;
- a carousel that hides its off-screen slides with `aria-hidden` but leaves their links in the Tab order;
- a closed menu or drawer hidden with `aria-hidden` and moved off screen, rather than hidden with `hidden` or `display: none`;
- `aria-hidden="true"` on a whole page section, behind a dialog that doesn't really keep focus inside.

axe looks at the outermost `aria-hidden="true"` element and everything inside it. Content passes when every focusable element in it is out of the Tab order: it has `tabindex="-1"`, it's a form control (`button`, `input`, `select`, `textarea`) that is `disabled`, it's inside an `inert` element, or it's hidden with `display: none` or `visibility: hidden`.

axe asks a person to check (`needs-review`) when:

- a dialog that looks modal is open (for example `<dialog open aria-modal="true">`), because axe can't tell whether the dialog keeps focus away from the hidden content. Content behind a dialog opened with `showModal()` passes, because the browser makes the rest of the page `inert`;
- each focusable element inside has an `onfocus` handler, which may move focus somewhere else straight away.

The engine then settles the question itself when it can. It gives focus to each focusable element in the hidden container, waits 50 ms, and looks at where focus went. When every one of them sent focus straight on to something outside every `aria-hidden` element, they are focus-trap sentinels: the empty or off-screen elements a dialog library puts before and after a modal dialog, so that Tab wraps around inside it. Nobody using a keyboard ever stops on them, which is ACT rule 6cfa84's Passed Example 4, so the question is dropped. A hidden element that keeps focus keeps the question. Focus and the scroll position are put back afterwards. axe's `violation` results are never changed.

## Who it affects

Keyboard users who also use a screen reader. Tab moves to the hidden link, and the screen reader says nothing, or only "link", so they don't know where they are or what pressing Enter will do. Keyboard users who don't use a screen reader still have to Tab through the extra stop. Voice control users can't name or number a control that is hidden from the accessibility tree, even though they can see it.

## How to fix

Pick one: either the content is for everyone, or it is for no one.

- If it's a repeat of something next to it, don't hide it: make it part of one link. Put the image and the product name inside the same `<a>`, and give the image `alt=""` because the name already says it.
- If it's decoration, hide only the parts that can't take focus, such as an icon inside a button that already has text.
- If it's hidden from everyone for now (a closed menu, an off-screen slide), hide it with the `hidden` attribute, `display: none` or `inert`, not with `aria-hidden` alone.

```html
<!-- Before: two links to the same place, one hidden from screen readers but not from Tab -->
<a href="/products/rain-jacket" aria-hidden="true">
  <img src="/_assets/image-set/jacket-front.svg" alt="" width="120" height="120" />
</a>
<h2><a href="/products/rain-jacket">Hooded rain jacket</a></h2>

<!-- After: one link holds both -->
<a href="/products/rain-jacket">
  <img src="/_assets/image-set/jacket-front.svg" alt="" width="120" height="120" />
  <span>Hooded rain jacket</span>
</a>
```

Adding `tabindex="-1"` to the hidden link also clears the finding, but voice control users still see a link they can't name or number. Use it only when one link really can't hold both.

**React and Vue:** the attribute is the same, `aria-hidden="true"`. Icon components often set it on the `<svg>` for you, which is fine as long as the icon itself isn't the focusable element.

## Correct pattern

A product card. One link holds the image and the product name, and the decorative icon in the button is hidden with `aria-hidden` because it can't take focus and the button's text already names it.

```html
<ul class="products">
  <li class="card">
    <a href="/products/rain-jacket">
      <img src="/_assets/image-set/jacket-front.svg" alt="" width="120" height="120" />
      <span>Hooded rain jacket</span>
    </a>
    <p>€89</p>
    <button type="button">
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 16 16">
        <path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2" />
      </svg>
      Add to basket
    </button>
  </li>
</ul>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/jackets --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-hidden-focus` no longer fires on that element. For menus, drawers and carousels, scan the page in each state (Clear A11Y's states engine opens them for you), and press Tab through the page once to check that focus never lands on something you can't see or hear.

## Examples

- Barrier: [`fixtures/site/static/aria-hidden-focusable.html`](../../../fixtures/site/static/aria-hidden-focusable.html) (a product image link hidden with `aria-hidden="true"` that is still in the Tab order)
- Correct pattern: [`fixtures/site/static/aria-hidden-focus-ok.html`](../../../fixtures/site/static/aria-hidden-focus-ok.html) (the code above)
- Correct pattern: [`fixtures/site/static/aria-hidden-focus-sentinel-ok.html`](../../../fixtures/site/static/aria-hidden-focus-sentinel-ok.html) (a modal dialog with focus-trap sentinels inside `aria-hidden` wrappers; each sends focus into the dialog)

## Further reading

- [axe-core rule `aria-hidden-focus` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-hidden-focus)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [`aria-hidden`](https://www.w3.org/TR/wai-aria-1.2/#aria-hidden) in WAI-ARIA 1.2 (W3C)
- [ACT rule: ARIA hidden element has no focusable content](https://www.w3.org/WAI/standards-guidelines/act/rules/6cfa84/proposed/) (W3C)
- Related Clear A11Y rules: [`voice/hidden-from-numbers`](../voice/hidden-from-numbers.md) and [`link-name`](link-name.md)
