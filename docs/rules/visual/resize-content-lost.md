---
id: visual/resize-content-lost
title: Links or controls gone at 200% zoom
engine: engine-visual
wcag: [1.4.4]
tier: needs-review
---

# Links or controls gone at 200% zoom

**Rule:** `visual/resize-content-lost` · **WCAG:** 1.4.4 · **Tier:** `needs-review` · **Engine:** `engine-visual`

## What it catches

Links, buttons or form fields that the page shows at full size and hides at 200% zoom, with nothing in their place. A typical case is a sidebar menu hidden with `display: none` in a media query for narrower screens, with no menu button to open it. Browser zoom at 200% gives the page half as many CSS pixels, so a 1280 px window gets the 640 px layout, and every style for screens narrower than that applies.

## Who it affects

People with low vision who zoom in to read. 1.4.4 asks for text resized to 200% "without loss of content or functionality": when the menu disappears, so does the way to their orders, settings or help.

## How it's measured

From viewports at least 1024 px wide, in the page's own state, the engine lists the links, buttons and form fields shown at the scan viewport (with their names and link targets), lays the page out at the first 200% zoom layout (640 × 400 from 1280 × 800) and lists them again. An item is lost when it isn't shown at 200% zoom and nothing shown there does the same thing: the same link target, or a link or button with the same name.

Lost items are only reported when nothing new appears at 200% zoom. A menu button, a "More" link or any other new control may lead to them, and the engine doesn't open it at this size; the 320 CSS px check ([`visual/reflow-content-lost`](reflow-content-lost.md), SC 1.4.10) does. Findings are grouped by the region the items sit in (`nav`, `aside`, `footer` and so on), at most three regions per page, and the screenshot shows the region at full size.

It is always `needs-review`: the items may be on another page that the zoomed layout links to. The question lists them and asks whether people can still reach them another way.

It reuses the zoom layout the text resize checks already lay out, so it adds two page evaluations (the lists) and no extra layout.

**Limits.** Items in same-origin frames aren't listed. Content that only moves (scrolled out of view, or below the fold) isn't lost.

## How to fix

Move what doesn't fit behind a control that opens it, instead of hiding it:

```html
<button type="button" id="menu-button" aria-expanded="false" aria-controls="account-nav">
  Account menu
</button>
<nav id="account-nav" aria-label="Account">…</nav>
```

```css
#menu-button {
  display: none;
}
@media (max-width: 800px) {
  #menu-button {
    display: inline-block;
  }
  #account-nav {
    display: none;
  }
  #account-nav.open {
    display: block;
  }
}
```

Move secondary links into the footer, and never hide form fields or buttons at narrower widths unless the same function is reachable another way.

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized without assistive technology up to 200 percent without loss of content or functionality.

## Examples

- Barrier: [`fixtures/site/visual/resize-content-lost.html`](../../../fixtures/site/visual/resize-content-lost.html) (an account menu hidden below 800 px)
- Correct pattern: [`fixtures/site/visual/resize-content-lost-ok.html`](../../../fixtures/site/visual/resize-content-lost-ok.html) (the menu behind a button that opens it)
