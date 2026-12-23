---
axe: marquee
title: Scrolling text in a marquee element
wcag: [2.2.2]
---

# Scrolling text in a marquee element

**Rule:** `static/marquee` · **WCAG:** 2.2.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `marquee`)

## What it catches

A `<marquee>` element that is shown on the page. `<marquee>` is an old, non-standard element that scrolls its content across the page, and browsers still support it. The scrolling starts on its own, never ends, and the element has no built-in way for the reader to pause it. axe reports every `<marquee>` that is visible on screen; one hidden with `display: none` or moved off screen isn't reported.

The usual causes are news and offer tickers in old templates, notices in a content management system, and HTML pasted into a rich text field.

axe looks only for the element. A ticker built with a CSS animation or a script is measured by Clear A11Y's [`visual/motion-without-pause`](../visual/motion-without-pause.md), which watches the page for motion and checks that a pause control stops it. Browsers move a `<marquee>` in a way a page script can't watch, so that rule may not see it; this rule finds it from the markup.

## Who it affects

People with attention deficit disorders or other cognitive disabilities, who can't focus on the rest of the page while something moves beside it. People who read slowly, or read with a screen magnifier, who can't finish a line before it scrolls away. Screen reader users get the whole text at once, but sighted keyboard and voice control users can't stop it to read it.

## How to fix

Replace the `<marquee>` with content that stays still. A short list or a paragraph almost always works better than a ticker.

```html
<!-- Before: offers that scroll forever -->
<marquee>Free delivery over 50 euros · New trail shoes in stock · Repairs while you wait</marquee>

<!-- After: the same offers, still -->
<ul class="offers">
  <li>Free delivery over 50 euros</li>
  <li>New trail shoes in stock</li>
  <li>Repairs while you wait</li>
</ul>
```

Also:

- **If it must scroll,** build it with a CSS animation and add a visible button next to it that pauses it (and starts it again), or make it stop within five seconds. Honour the reduced motion setting too (`@media (prefers-reduced-motion: reduce)`), but don't rely on it alone: most people never change it.
- **Content from editors:** strip `<marquee>` from the HTML your rich text field accepts, so it can't come back.

**React and Vue:** the same as HTML. Ticker components that animate should take a prop that starts them paused and render a pause button.

## Correct pattern

The shop's offers as a still list.

```html
<section class="offers-box" aria-labelledby="offers-heading">
  <h2 id="offers-heading">This week's offers</h2>
  <ul>
    <li>Free delivery on orders over 50 euros</li>
    <li>New trail shoes are in stock</li>
    <li>Bike repairs while you wait</li>
  </ul>
</section>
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

A finding counts as fixed when `static/marquee` no longer fires on that element. If you replaced it with an animated ticker, run a full scan too, so `visual/motion-without-pause` checks its pause button.

## Examples

- Barrier: [`fixtures/site/static/marquee-offers.html`](../../../fixtures/site/static/marquee-offers.html) (a shop's offers scrolling in a `<marquee>` next to the page content)
- Correct pattern: [`fixtures/site/static/marquee-ok.html`](../../../fixtures/site/static/marquee-ok.html) (the code above)

## Further reading

- [axe-core rule `marquee` on Deque University](https://dequeuniversity.com/rules/axe/4.14/marquee)
- [Understanding SC 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (W3C)
- [W3C failure F16: scrolling content without a way to pause it](https://www.w3.org/WAI/WCAG22/Techniques/failures/F16)
