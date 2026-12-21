---
id: keyboard/text-resize-tab-stop-lost
title: Control the keyboard reaches is lost when text is enlarged to 200%
engine: runner
wcag: [1.4.4]
tier: likely
---

# Control the keyboard reaches is lost when text is enlarged to 200%

**Rule:** `keyboard/text-resize-tab-stop-lost` · **WCAG:** 1.4.4 · **Tier:** `likely` (`needs-review` when new controls may lead to it, or when it is only covered) · **Engine:** `runner` (engine-keyboard's Tab walk with the text size doubled, joined by the runner)

## What it catches

A link, button or field that Tab reaches at the page's own text size but not with the browser's default text size doubled, the setting people with low vision change. A common cause is a "priority+" menu that hides the links that don't fit and offers nothing to reach them:

```html
<nav id="site-nav" aria-label="Main">
  <ul style="display: flex; width: 220px; overflow: hidden">
    <li><a href="/">Home</a></li>
    <li><a href="/shop">Shop</a></li>
    <li><a href="/help">Help</a></li>
  </ul>
</nav>
<script>
  // Hides the links that don't fit. With bigger text, "Help" no longer fits: it is hidden and
  // there is no "More" button.
  const list = document.querySelector('#site-nav ul');
  const items = [...list.children];
  const fit = () => {
    for (const item of items) item.hidden = false;
    for (let i = items.length - 1; i > 0 && list.scrollWidth > list.clientWidth; i--)
      items[i].hidden = true;
  };
  new ResizeObserver(fit).observe(document.body);
  fit();
</script>
```

It also catches a control Tab still reaches with bigger text but that can't be seen while it has focus: off screen, clipped by a box with a fixed height and `overflow: hidden`, invisible (`opacity: 0`), or covered by a fixed or sticky bar that grew with its text.

Other 1.4.4 checks look at the text: [`visual/text-resize-clipped`](../visual/text-resize-clipped.md) finds text cut off, and [`visual/resize-content-lost`](../visual/resize-content-lost.md) finds links and controls that disappear at 200% zoom. This rule looks at what the keyboard can still reach when only the text is bigger.

## Who it affects

People with low vision enlarge text in the browser's settings so they can read it, and many of them use a keyboard. A link or button the keyboard can't reach at that size is a function they lose, unless they shrink the text back and can no longer read the page.

## WCAG and tier

[1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) asks that text can be resized up to 200% without loss of content or functionality. The tier is `likely`, not `violation`: the key presses show the control is lost with bigger text, but 1.4.4 can also be met with browser zoom alone, and the same function may be offered another way the check can't see.

A person decides (`needs-review`) in two cases:

- New controls appear with bigger text (a "More" button, a menu button) that may lead to the control, but none that the check opened shows it. The question names them: "With the browser's default text size doubled (200%), Tab no longer reaches the link "Help", which it reaches at the page's own text size. New controls appear ("More"). Can keyboard users still reach it, or a control that does the same, with text enlarged to 200%?"
- The control is only covered by a fixed or sticky bar while it has focus.

## How it's detected

The runner joins two engines, because engines never import each other. On a fresh load of the page's default state, in each scan viewport:

1. It walks the Tab order with engine-keyboard's walker at the page's own text size, from the top of the page, with real key presses.
2. It doubles the browser's default text size through the Chrome DevTools Protocol (`Page.setFontSizes`), the same text-only resize engine-visual's 1.4.4 checks use, so text in `rem`, `em` and `%` grows and text in `px` doesn't. When no focusable element's text grows by a quarter or more (a page sized all in px), nothing can be lost to bigger text and the walk is skipped.
3. It walks the Tab order again and compares the two walks, then looks for the lost controls the same way as [`keyboard/reflow-tab-stop-lost`](reflow-tab-stop-lost.md): a shown stop with the same accessible name, or up to 3 new menu buttons, disclosures or "More" buttons opened with Enter, rule out a loss.

Pages are skipped when nothing on them can change with the text size: no width media or container query, no inline script that reads sizes and no focusable element inside a box that hides its overflow. At most 5 controls are reported per page view; `evidence.data.lostTotal` counts the rest.

### Cost and options

This walk and the [320 px walk](reflow-tab-stop-lost.md) share one walk at the scan viewport, at most `keyboard.zoomWalkMaxStops` presses each (default 60), and one time budget (60% of `timeoutMs`, at most 40 seconds). A walk that stops before it saw the whole Tab order, or a layout the budget can't fit, is reported in `incompletePages` for this rule.

Turn the check off with `"keyboard": { "zoomWalkMaxStops": 0 }` (both walks), or `"visual": { "textResize": false }` (this walk and engine-visual's text resize checks). It runs only when the keyboard and visual engines both run, in Chromium.

## Evidence

`evidence.data` has the `mode` (`text-size`), the `textSize` (`200%`), the `baseViewport`, the `kind` (`missing`, `hidden` or `covered`) and for hidden controls the `reason`, the control's stop in each walk (`before`, `after`), how each walk ended (`walk`), the names of controls that only appear with bigger text (`newControls`) and the ones opened (`opened`). `evidence.focusPath` is the first 30 stops of the walk with bigger text.

## How to fix

- Let containers grow with their text: no fixed heights with `overflow: hidden` around links and buttons. Use `min-height` instead of `height`.
- When links no longer fit, move them behind a button that opens a list of them from the keyboard, instead of only hiding them:

```html
<nav id="site-nav" aria-label="Main">
  <ul>
    …
  </ul>
  <button type="button" aria-expanded="false" aria-controls="more-list" hidden>More</button>
  <ul id="more-list" hidden></ul>
</nav>
```

Show the button when the script hides a link, put a copy of each hidden link in the list, and toggle the list's `hidden` and the button's `aria-expanded` when it is pressed.

- Size breakpoints in `em` or `rem` so the layout changes to its small-screen form, with its menu button, when the text gets bigger.

## Examples

- Barrier: [`fixtures/site/keyboard/text-resize-tab-stop-lost.html`](../../../fixtures/site/keyboard/text-resize-tab-stop-lost.html), a menu that hides links that don't fit, with no "More" button
- Correct pattern: [`fixtures/site/keyboard/text-resize-tab-stop-lost-ok.html`](../../../fixtures/site/keyboard/text-resize-tab-stop-lost-ok.html), the hidden links move behind a "More" button
