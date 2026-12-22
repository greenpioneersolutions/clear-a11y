---
id: keyboard/reflow-tab-stop-lost
title: Control the keyboard reaches at full width is lost at 320 CSS px
engine: runner
wcag: [1.4.10]
tier: likely
---

# Control the keyboard reaches at full width is lost at 320 CSS px

**Rule:** `keyboard/reflow-tab-stop-lost` · **WCAG:** 1.4.10 · **Tier:** `likely` (`needs-review` when new controls may lead to it, or when it is only covered) · **Engine:** `runner` (engine-keyboard's Tab walk in engine-visual's 320 px layout, joined by the runner)

## What it catches

A link, button or field that Tab reaches at the scan viewport but not at 320 CSS px wide, the width a 1280 px window has at 400% zoom:

```html
<div id="filters" role="group" aria-label="Filter by size">
  <button type="button" aria-pressed="false">Size 7</button>
  <button type="button" aria-pressed="false">Size 8</button>
</div>
<script>
  // On small screens the filters become a "swipe to scroll" row, out of the Tab order.
  const narrow = matchMedia('(max-width: 600px)');
  const apply = () => {
    for (const b of document.querySelectorAll('#filters button'))
      b.tabIndex = narrow.matches ? -1 : 0;
  };
  narrow.addEventListener('change', apply);
  apply();
</script>
```

It also catches a control Tab still reaches at 320 px but that can't be seen while it has focus:

- **off screen**: outside the screen even after the browser scrolled to it, for example in a fixed panel taller than the screen;
- **clipped**: inside a box with `overflow: hidden` that leaves no room for it;
- **invisible**: `opacity: 0` on it or a parent;
- **covered**: every point of it is under a fixed or sticky bar.

The visual check [`visual/reflow-content-lost`](../visual/reflow-content-lost.md) finds links and controls that are no longer shown at 320 px. This rule finds what the keyboard loses, which includes controls that are still shown but taken out of the Tab order. When both find the same control, it is reported once, by `visual/reflow-content-lost`, with the Tab walk added to its evidence (`evidence.data.tabWalk`).

## Who it affects

People with low vision zoom in to 400% and many of them use a keyboard, or a switch or voice control that moves focus the same way. A control the keyboard can't reach at that size is a function they lose: they can't filter the results, open a page or submit the form without zooming back out, and many can't read the page when they do.

## WCAG and tier

[1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) asks that content can be used at 320 CSS px wide without loss of information or functionality. The tier is `likely`: the key presses show the control is lost, but the same function may be offered another way the check can't see, such as on another page.

A person decides (`needs-review`) in two cases:

- New controls appear at 320 px (a menu button, a "More" link) that may lead to the control, but none that the check opened shows it. The question names them: "At 320 CSS px wide (400% zoom), Tab no longer reaches the link "Help", which it reaches at 1280 px. New controls appear ("Menu"). Can keyboard users still reach it, or a control that does the same, at 320 CSS px wide?"
- The control is only covered by a fixed or sticky bar while it has focus. People can sometimes scroll it into view.

## How it's detected

The runner joins two engines, because engines never import each other. On a fresh load of the page's default state, in each scan viewport wider than 320 px:

1. It walks the Tab order with engine-keyboard's walker at the scan viewport, from the top of the page, with real key presses.
2. It lays the page out at 320 × 256 CSS px, the size engine-visual uses for reflow, and walks the Tab order again.
3. It compares the two walks. A control that was shown while it had focus in the first walk is lost when the second walk reaches it hidden or covered, or doesn't reach it at all. A control is only called unreachable when the second walk saw the whole Tab order (focus left the page).
4. A control is not lost when a stop with the same accessible name is shown in the second walk (a separate small-screen copy of the control). Before reporting, the check opens up to 3 controls that only appear at 320 px and look like they lead somewhere: a menu button or disclosure (`aria-expanded="false"`, a closed `<summary>`, `aria-haspopup`, `popovertarget`, `commandfor`), a button with `aria-controls`, or a button whose name says "Menu", "More", "Back", "Show" and the like. Controls whose panel (the `aria-controls`, `popovertarget` or `commandfor` target, or a summary's `<details>`) holds lost controls, or same-name copies of them, are opened first, the ones holding the most first; then names like "Menu", "Navigation" or "More"; then the rest, in Tab order. It focuses each one and presses Enter, and keeps going until every lost control is found or 3 are open. A lost control that then is focusable and shown, or has a focusable, shown twin with the same name, after any of them was opened, is not reported. Other new controls are never pressed.

Pages are skipped when nothing on them can change with the width: no width media or container query, no inline script that reads the window size and no focusable element inside a box that hides its overflow. At most 5 controls are reported per page view; `evidence.data.lostTotal` counts the rest.

### Cost and options

The check costs up to three Tab walks per page and viewport (this one, the [200% text walk](text-resize-tab-stop-lost.md) and the one at the scan viewport they share), each with at most `keyboard.zoomWalkMaxStops` presses (default 60), plus up to 3 key presses per layout to open new controls. It has its own time budget: 60% of `timeoutMs`, at most 40 seconds. A walk that hits the cap, a Tab cycle or a frame before it saw the whole Tab order, or a layout the budget can't fit, is reported in `incompletePages` for this rule (reason `cap`, `incomplete` or `time-budget`), so the run doesn't call those controls fixed.

Turn the check off with `"keyboard": { "zoomWalkMaxStops": 0 }` (both walks), or `"visual": { "reflow": false }` (this walk and engine-visual's reflow checks). It runs only when the keyboard and visual engines both run.

## Evidence

`evidence.data` has the `mode` (`reflow`), the `layout` (`320x256`), the `baseViewport`, the `kind` (`missing`, `hidden` or `covered`) and for hidden controls the `reason` (`off-screen`, `clipped`, `transparent` or `no-size`), the control's stop in each walk (`before`, `after`), how each walk ended (`walk`), the names of controls that only appear at 320 px (`newControls`) and the ones opened (`opened`). `evidence.focusPath` is the first 30 stops of the 320 px walk.

## How to fix

Keep every control in the Tab order and on screen at 320 CSS px wide:

- Let rows wrap (`flex-wrap: wrap`) instead of turning them into a row that only scrolls with a finger. If a row must scroll sideways, keep its controls in the Tab order; the browser scrolls the row to the focused control.
- Move controls that no longer fit behind a menu or disclosure button that opens with Enter and Space and has `aria-expanded`:

```html
<button type="button" aria-expanded="false" aria-controls="shop-nav">Shop menu</button>
<nav id="shop-nav" aria-label="Shop">…</nav>
```

- Don't set `tabindex="-1"`, `display: none` or `visibility: hidden` on controls at small widths unless something else at that width leads to them.
- Give fixed and sticky panels `max-height: 100%` and `overflow-y: auto`, so the controls at their bottom can be scrolled into view.

## Examples

- Barrier: [`fixtures/site/keyboard/reflow-tab-stop-lost.html`](../../../fixtures/site/keyboard/reflow-tab-stop-lost.html), size filters taken out of the Tab order below 600 px
- Correct pattern: [`fixtures/site/keyboard/reflow-tab-stop-lost-ok.html`](../../../fixtures/site/keyboard/reflow-tab-stop-lost-ok.html), the shop menu behind a "Shop menu" button below 600 px
- Correct pattern: [`fixtures/site/keyboard/reflow-tab-stop-lost-menu-ok.html`](../../../fixtures/site/keyboard/reflow-tab-stop-lost-menu-ok.html), a docs layout: the sidebar, the header's GitHub link and theme select behind a "Menu" button, and "On this page" behind a disclosure
