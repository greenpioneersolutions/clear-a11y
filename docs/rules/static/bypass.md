---
axe: bypass
title: No way to skip the repeated header and menu
wcag: [2.4.1]
---

# No way to skip the repeated header and menu

**Rule:** `static/bypass` · **WCAG:** 2.4.1 · **Tier:** `needs-review` (axe always asks a person about this rule) · **Engine:** `engine-static` (axe-core rule `bypass`)

## What it catches

A page with none of the three things axe-core accepts as a way past the header and menu that repeat on every page: an in-page link (`href="#..."`, usually a skip link), a heading, or a `main` landmark. The usual causes are templates built from `<div>`s, with the menu at the top, the content in a plain `<div>` and the page "title" styled to look like a heading without being one.

axe only checks that one of the three exists somewhere on the page. It doesn't follow the skip link, check where the `main` landmark starts, or know whether the block repeats on other pages, so it never fails this rule on its own: it always asks. Clear A11Y answers much of that question by measuring:

- The keyboard engine follows the page's skip links and skip buttons, presses a control that hides the menu, and checks whether the content comes before the menu. When one of these works, it records a pass and the runner drops this question ([ADR 0003](../../adr/0003-engine-pass-records.md)).
- When the keyboard and at engines both run, the runner also tries what screen reader users do: from the top of the page it presses "next heading" up to twice and "next main landmark" once with engine-at's virtual screen reader. When one reaches the content past the menu, it records a pass (`heading-navigation` or `main-navigation`, [ADR 0003, Amendment 6](../../adr/0003-engine-pass-records.md), Proposed). When the only headings after the start of the menu are inside it, it asks [`keyboard/skip-link-missing`](../keyboard/skip-link-missing.md#screen-reader-navigation): axe counts any heading, but one in the menu is no way past it.
- When nothing works, it reports [`keyboard/skip-link-missing`](../keyboard/skip-link-missing.md) on the block itself, with the number of Tab presses it costs. A skip link that points nowhere is [`keyboard/skip-link-broken`](../keyboard/skip-link-broken.md), and one that sits behind most of the menu is [`keyboard/skip-link-late`](../keyboard/skip-link-late.md).
- When a scan covers several pages of one site, the runner compares their blocks of links: a block on other pages too is `likely`, and a block found on no other page is not a repeated block, so its question is dropped.

## Who it affects

Keyboard-only and switch users press Tab through every link in the header and menu, on every page, before they reach what they came for. Screen reader users hear the same links again on each page, or have to read through them, because there is no heading or landmark to jump to. Screen magnifier users have to scroll past the same block each time.

## How to fix

Give the page all three, so it works for keyboard users and for screen reader users:

1. **A skip link** as the first thing in the page, pointing at the content. It can stay off screen until it has focus, but it must become visible when it does.
2. **A `main` landmark** around the content, after the header and menu (not around them).
3. **A heading** at the start of the content, usually the page's `<h1>`.

Before:

```html
<div class="header">
  <a href="/">Trail Shop</a>
  <div class="menu">...</div>
</div>
<div class="content">
  <div class="page-title">Camping</div>
  ...
</div>
```

After:

```html
<a class="skip" href="#main">Skip to main content</a>
<header>
  <a href="/">Trail Shop</a>
  <nav aria-label="Main">...</nav>
</header>
<main id="main">
  <h1>Camping</h1>
  ...
</main>
```

```css
.skip {
  position: absolute;
  left: -9999px;
}
.skip:focus {
  left: 8px;
  top: 8px;
  background: #fff;
  padding: 8px;
}
```

Check where the skip link lands: press it, then press Tab once. Focus should reach the first link or control in the content, not the menu. If it doesn't, the link's `href` doesn't match the `id` of the content, or the target sits before the menu.

**React and Vue:** the markup is the same. In a single-page app, keep the skip link and `<main id="main">` in the layout component that wraps every route, so every view has them. With a client-side router, a link to `#main` may be taken as a route; render a plain `<a href="#main">` outside the router's link component, or move focus to the `main` element in a click handler.

## Correct pattern

A skip link first, the site menu in a named `nav`, and the content in `main`, starting with its heading.

```html
<a class="skip" href="#main">Skip to main content</a>
<header>
  <a href="?section=home">Trail Shop</a>
  <nav aria-label="Main">
    <ul>
      <li><a href="?section=shoes">Shoes</a></li>
      <li><a href="?section=clothing">Clothing</a></li>
      <li><a href="?section=camping">Camping</a></li>
      <li><a href="?section=sale">Sale</a></li>
      <li><a href="?section=stores">Stores</a></li>
    </ul>
  </nav>
</header>
<main id="main">
  <h1>Camping</h1>
  <p>Tents, sleeping bags and stoves for a night out or a month on the trail.</p>
  <p><a href="?item=tent">Two-person tent, 249 euros</a></p>
</main>
```

## Retest

Scan the page again with the static and keyboard layers. The keyboard layer is the one that follows the skip link and settles axe's question:

```sh
clear-a11y scan http://localhost:3000/camping --engines static,keyboard
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when neither `static/bypass` nor `keyboard/skip-link-missing` fires on the page. Then try it yourself: load the page, press Tab once and Enter, then Tab again. You should be in the content.

## Examples

- Barrier: [`fixtures/site/static/bypass-no-structure.html`](../../../fixtures/site/static/bypass-no-structure.html) (a site menu with no skip link, heading or main landmark)
- Correct pattern: [`fixtures/site/static/bypass-ok.html`](../../../fixtures/site/static/bypass-ok.html) (the code above)

## Further reading

- [axe-core rule `bypass` on Deque University](https://dequeuniversity.com/rules/axe/4.14/bypass)
- [Understanding SC 2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html) (W3C)
