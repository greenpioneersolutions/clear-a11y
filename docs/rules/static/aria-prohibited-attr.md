---
axe: aria-prohibited-attr
title: Name given to an element that can't have one
wcag: [4.1.2]
---

# Name given to an element that can't have one

**Rule:** `static/aria-prohibited-attr` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when the element has text of its own or `aria-labelledby` points at visible text · **Engine:** `engine-static` (axe-core rule `aria-prohibited-attr`)

## What it catches

An `aria-label` or `aria-labelledby` on an element whose role can't be named. Some roles are only containers or text: a `<div>` or `<span>` with no role, `role="none"` or `role="presentation"`, and text elements such as `<p>`, `<code>`, `<em>`, `<strong>`, `<i>`, `<b>` and `<small>`. ARIA forbids naming them, so screen readers often skip the name.

The usual cause is a `<div>` or `<span>` that stands for something without being marked as it: a star rating drawn with CSS and given `aria-label="Rated 4 out of 5"`, an icon `<i>` or `<span>` with an `aria-label`, or a status dot with an `aria-label` and nothing else.

axe reports a `violation` when the element has no text of its own, because then the name is the only thing it has and it may never be read. axe asks a person to check (`needs-review`) when:

- the element has text inside it: screen readers read that text, and a person checks whether the name you wrote says something the text doesn't;
- `aria-labelledby` is the only name and it points at text on the page that screen readers can read, which is usually also read nearby;
- `aria-labelledby` points at an id that isn't on the page.

An element inside a control (a `<span>` inside a `<button>`, for example) isn't reported, and neither are custom elements such as `<my-icon>`. Elements hidden from screen readers aren't checked.

## Who it affects

Screen reader users may hear nothing at all. A star rating drawn with CSS on a `<div aria-label="Rated 4 out of 5">` is skipped by many screen readers, so they never learn how the product was rated. Braille display users get nothing either. Sighted users see the stars, so the information exists for some people and not others.

## How to fix

Give the element a role that can be named, or move the words into text. For a picture made of shapes or icons, such as a star rating, `role="img"` with `aria-label` makes it one named image. Mark any parts inside it as decorative.

```html
<!-- Before: a plain div can't have a name, so the rating may never be read -->
<div class="stars" aria-label="Rated 4 out of 5">
  <span class="star"></span>
  <span class="star"></span>
</div>

<!-- After: role="img" makes the rating an image whose name is read -->
<div class="stars" role="img" aria-label="Rated 4 out of 5">
  <span class="star"></span>
  <span class="star"></span>
</div>
```

Other fixes:

- **Visible text is the best name.** "4 out of 5" written next to the stars helps everyone, and needs no ARIA.
- **Text for screen readers only:** put it inside the element in a visually hidden `<span>`, instead of an `aria-label` on a `<div>`.
- **An icon that does something** belongs in a `<button>` or a link, which can have an `aria-label`.
- **Don't add `role="none"` or `role="presentation"`** to an element you want named: those roles remove it from the accessibility tree.

**React:** JSX writes `role` and `aria-label` the same way. A rating or icon component that takes a label should put `role="img"` on its wrapper, or render the label as text. **Vue:** the same as HTML.

## Correct pattern

A star rating drawn with CSS, named as one image. The stars inside are plain shapes with no text, so the image's name is all a screen reader reads.

```html
<p>Trail walking boots</p>
<div id="rating" class="stars" role="img" aria-label="Rated 4 out of 5">
  <span class="star"></span>
  <span class="star"></span>
  <span class="star"></span>
  <span class="star"></span>
  <span class="star star-empty"></span>
</div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/product --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-prohibited-attr` no longer fires on that element. If you added `role="img"`, [`role-img-alt`](role-img-alt.md) checks its name from then on.

## Examples

- Barrier: [`fixtures/site/static/rating-aria-label-div.html`](../../../fixtures/site/static/rating-aria-label-div.html) (a CSS star rating named with `aria-label` on a plain `<div>`)
- Correct pattern: [`fixtures/site/static/aria-prohibited-attr-ok.html`](../../../fixtures/site/static/aria-prohibited-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-prohibited-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-prohibited-attr)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Roles that can't be named](https://www.w3.org/TR/wai-aria-1.2/#namefromprohibited) in WAI-ARIA 1.2 (W3C)
- [ARIA Authoring Practices: Providing accessible names](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/)
