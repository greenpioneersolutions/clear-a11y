---
axe: link-name
title: Link without a name
wcag: [2.4.4, 4.1.2]
---

# Link without a name

**Rule:** `static/link-name` · **WCAG:** 2.4.4, 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `link-name`)

## What it catches

A link (an `<a>` element with an `href`) that has no text for a screen reader to announce. A link passes when it has text inside it, including the `alt` of an image inside it, or an `aria-label`, an `aria-labelledby` or a `title`.

The usual causes:

- icon links, such as a basket, a social network logo, or a "×" drawn with an icon font or with an SVG marked `aria-hidden`;
- image links whose image has `alt=""` or no alt at all;
- empty links that only show a background image set in CSS.

Links hidden from screen readers (`display: none`, the `hidden` attribute or `aria-hidden="true"`) are skipped. A link that is hidden that way but can still get keyboard focus is a different problem, which axe's `aria-hidden-focus` rule reports.

axe checks that a link has a name, not that the name makes sense: "Click here" and "Read more" pass. Clear A11Y's [`at/link-text-generic`](../at/link-text-generic.md) reports the same generic text used for different destinations, and the opt-in AI judge [`ai/link-purpose`](../ai/link-purpose.md) asks whether a link's text says where it goes. Elements with `role="link"` that aren't `<a href>` are checked by another axe rule, `aria-command-name`.

## Who it affects

Screen reader users hear "link", or the web address read out, and have to follow the link to find out where it goes. Many of them skim a page by listing all its links, and a link with no name is a blank line in that list. Voice control users can't say the link's name to follow it, so they fall back to slower commands.

## How to fix

Put text inside the link that says where it goes. When the design shows only an icon, give the link a name with `aria-label` (or with text that is visually hidden), and hide the icon itself from screen readers with `aria-hidden="true"`.

```html
<!-- Before: the only content is an icon hidden from screen readers -->
<a href="/basket">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</a>

<!-- After -->
<a href="/basket" aria-label="Basket">
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">…</svg>
</a>
```

Also:

- **An image that is the link's only content** names the link through its `alt`. Describe the destination: `alt="Trail Shop home"` on a logo that links to the home page.
- **An image and text in the same link:** give the image `alt=""`, so the name isn't read twice.
- **Visible text beats a hidden name** when there is room. Everyone can read it, and voice control users don't have to guess what to say. Clear A11Y's [`voice/no-visible-label`](../voice/no-visible-label.md) asks about icon-only links whose name isn't a word people would guess.
- **A `title` alone** passes the rule, but sighted keyboard and touch users never see it. Prefer text or `aria-label`.

**React and Vue:** nothing differs; `aria-label` keeps its hyphen in JSX. Router link components (Next.js and React Router `<Link>`, Vue's `<RouterLink>`) pass `aria-label` on to the `<a>` they render.

## Correct pattern

A header with a logo whose `alt` names the link, an icon link named by `aria-label` and a text link, and a product link with an image and text.

```html
<header>
  <a href="/">
    <img src="/_assets/trail-shop-logo.svg" alt="Trail Shop home" width="120" height="32" />
  </a>
  <nav aria-label="Account">
    <a href="/basket" aria-label="Basket">
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
        <path d="M3 4h3l3 11h10l2-8H7" fill="none" stroke="currentColor" stroke-width="2" />
      </svg>
    </a>
    <a href="/account">Your account</a>
  </nav>
</header>
<a href="/jackets/hooded-rain-jacket">
  <img src="/_assets/image-set/jacket-front.svg" alt="" width="120" height="120" />
  Hooded rain jacket
</a>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/ --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/link-name` no longer fires on that link.

## Examples

- Barrier: [`fixtures/site/static/link-no-name.html`](../../../fixtures/site/static/link-no-name.html) (a basket link that is only a hidden icon)
- Correct pattern: [`fixtures/site/static/link-name-ok.html`](../../../fixtures/site/static/link-name-ok.html) (the code above)

## Further reading

- [axe-core rule `link-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/link-name)
- [Understanding SC 2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html) (W3C)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- Related Clear A11Y rules: [`at/link-text-generic`](../at/link-text-generic.md) (the same generic text for different destinations), [`ai/link-purpose`](../ai/link-purpose.md) (link text that doesn't say where it goes) and [`button-name`](button-name.md) (buttons without a name)
