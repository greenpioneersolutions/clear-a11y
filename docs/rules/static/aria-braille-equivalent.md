---
axe: aria-braille-equivalent
title: Braille-only text with no spoken version
wcag: [4.1.2]
---

# Braille-only text with no spoken version

**Rule:** `static/aria-braille-equivalent` · **WCAG:** 4.1.2 · **Tier:** always `needs-review` (axe asks a person to confirm every failure) · **Engine:** `engine-static` (axe-core rule `aria-braille-equivalent`)

## What it catches

ARIA 1.3 added two attributes that give braille displays their own, usually shorter, text:

- `aria-braillelabel` is a braille version of the element's name ("4/5" for "Rated 4 out of 5");
- `aria-brailleroledescription` is a braille version of a custom role description ("sld" for "slide").

Each one is meant as an extra, never the only text. The rule reports an element when the spoken version is missing:

- it has a non-empty `aria-braillelabel` but no accessible name at all (no text inside, no `aria-label`, no `aria-labelledby`, no `alt`);
- it has a non-empty `aria-brailleroledescription` but no `aria-roledescription`, or an empty one.

A braille attribute that is empty or holds only spaces is ignored. axe never reports this rule as a `violation`: it asks a person to confirm every failure.

## Who it affects

Braille display users, including deafblind people who rely on braille alone, and screen reader users who listen and read braille at the same time. A short braille form only makes sense next to the full spoken text it stands for. ARIA tells browsers not to pass a braille role description on when there is no spoken one, so it may never reach the display at all. With a braille label and no name, people who listen hear an unnamed element, and the braille text has no full form for anyone to learn it from.

## How to fix

Add the spoken version, or remove the braille attribute. Most pages need neither attribute: screen readers already turn the normal name and role into braille. Use them only where a shorter braille form really helps, such as a long role description shown on every slide.

```html
<!-- Before: a braille role description with no spoken one -->
<section aria-labelledby="slide-title" aria-brailleroledescription="sld">…</section>

<!-- After: the spoken role description comes first, the braille one shortens it -->
<section
  aria-roledescription="slide"
  aria-brailleroledescription="sld"
  aria-labelledby="slide-title"
>
  …
</section>
```

For `aria-braillelabel`, give the element a name first: visible text, `alt`, `aria-label` or `aria-labelledby`. Support for both attributes in screen readers is still new, so the spoken name and role must work on their own.

**React and Vue:** both pass `aria-*` attributes through as written, hyphens and all, so the markup is the same as HTML.

## Correct pattern

A slide with a spoken role description and a shorter braille one, and a star rating named as an image with a short braille label.

```html
<section
  class="slide"
  aria-roledescription="slide"
  aria-brailleroledescription="sld"
  aria-labelledby="slide-title"
>
  <h2 id="slide-title">Sales by region</h2>
  <p>North and South grew this quarter; West fell back.</p>
</section>
<p>Trail walking boots</p>
<div class="stars" role="img" aria-label="Rated 4 out of 5" aria-braillelabel="4/5">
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
clear-a11y scan http://localhost:3000/slides --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-braille-equivalent` no longer fires on that element.

## Examples

- Barrier: [`fixtures/site/static/braille-roledescription-alone.html`](../../../fixtures/site/static/braille-roledescription-alone.html) (a slide with `aria-brailleroledescription` and no `aria-roledescription`)
- Correct pattern: [`fixtures/site/static/aria-braille-equivalent-ok.html`](../../../fixtures/site/static/aria-braille-equivalent-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-braille-equivalent` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-braille-equivalent)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [`aria-braillelabel`](https://w3c.github.io/aria/#aria-braillelabel) and [`aria-brailleroledescription`](https://w3c.github.io/aria/#aria-brailleroledescription) in WAI-ARIA 1.3 (W3C draft)
