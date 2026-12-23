---
axe: blink
title: Text in a blink element
wcag: [2.2.2]
---

# Text in a blink element

**Rule:** `static/blink` · **WCAG:** 2.2.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `blink`)

## What it catches

A `<blink>` element that is shown on the page. `<blink>` is an old, non-standard element that made its text flash on and off, with no way for the reader to stop it. axe reports every `<blink>` that is visible on screen; one hidden with `display: none` or moved off screen isn't reported.

Today's browsers no longer make `<blink>` flash: they draw it as plain inline text. The element is still worth removing:

- Sites often bring the effect back with a CSS animation or a script, and keep the `<blink>` element as the hook. Then the text really does flash, and nothing on the page stops it.
- Other user agents and old browsers may still flash it.
- It shows the author wanted the text to flash, which is the barrier SC 2.2.2 is about.

The usual causes are old templates and content copied from old pages, notices in a content management system ("New!", "Sale ends today!"), and HTML pasted into a rich text field.

axe looks only for the element. Text that flashes or moves because of CSS or a script, on any element, is measured by Clear A11Y's [`visual/motion-without-pause`](../visual/motion-without-pause.md), which watches the page and looks for a pause control. When a `<blink>` really flashes, both rules can report it. Animated images are [`visual/animated-image-without-pause`](../visual/animated-image-without-pause.md).

## Who it affects

People with attention deficit disorders or other cognitive disabilities, who can't focus on the rest of the page while something flashes beside it. People who read slowly, or read with a screen magnifier, who lose their place when text keeps disappearing. Flashing text is also harder to read for people with low vision.

## How to fix

Remove the `<blink>` element and show that the text matters in a way that stays still: bold text, a heading, a border or a background, or an icon with a text label.

```html
<!-- Before: an old blink element, which a CSS animation makes flash again -->
<p><blink>Sale ends Friday!</blink> Winter coats are 30% off.</p>

<!-- After: a still notice -->
<p class="notice">
  <strong>Sale ends Friday.</strong> Winter coats are 30% off until the shop closes on Friday.
</p>
```

Also:

- **If something must flash,** stop it within five seconds, or give a button next to it that pauses or hides it. Honour the reduced motion setting as well (`@media (prefers-reduced-motion: reduce)`), but don't rely on it alone: most people never change it.
- **Remove any CSS or script that revives the effect** (for example `blink { animation: … }`), not only the element.
- **Content from editors:** strip `<blink>` from the HTML your rich text field accepts, so it can't come back.

**React and Vue:** the same as HTML. Render a `<strong>` or a styled element in place of `<blink>`.

## Correct pattern

A sale notice that stands out with bold text and a border, and doesn't move.

```html
<p class="notice">
  <strong>Sale ends Friday.</strong> Winter coats are 30% off until the shop closes on Friday.
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/sale --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/blink` no longer fires on that element. If CSS or a script still makes the text flash, `visual/motion-without-pause` reports it in a full scan.

## Examples

- Barrier: [`fixtures/site/static/blink-element.html`](../../../fixtures/site/static/blink-element.html) (a sale notice in a `<blink>` element that a CSS animation makes flash)
- Correct pattern: [`fixtures/site/static/blink-ok.html`](../../../fixtures/site/static/blink-ok.html) (the code above)

## Further reading

- [axe-core rule `blink` on Deque University](https://dequeuniversity.com/rules/axe/4.14/blink)
- [Understanding SC 2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) (W3C)
- [W3C failure F47: using the blink element](https://www.w3.org/WAI/WCAG22/Techniques/failures/F47)
