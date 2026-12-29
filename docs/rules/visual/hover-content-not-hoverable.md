---
id: visual/hover-content-not-hoverable
title: Hover content disappears when the pointer moves onto it
engine: engine-visual
wcag: [1.4.13]
tier: likely
---

# Hover content disappears when the pointer moves onto it

**Rule:** `visual/hover-content-not-hoverable` · **WCAG:** 1.4.13 · **Tier:** `likely` (`violation` when trigger and content touch) · **Engine:** `engine-visual`

## What it catches

A tooltip or popup that appears on hover disappears as soon as the pointer moves from the trigger toward it, usually because it hides on the trigger's `mouseleave`, or because there is a gap between trigger and popup.

## Who it affects

People who use screen magnifiers: the popup is often outside the magnified area, so they move the pointer to it to read it, and it vanishes.

## How it's measured

Uses the triggers and the open step from [`visual/hover-content-not-dismissible`](hover-content-not-dismissible.md), in hover mode only (focus has no pointer to move). Content that already hid itself isn't tested (see [`visual/hover-content-not-persistent`](hover-content-not-persistent.md)). Trigger discovery includes open shadow roots (web components); closed shadow roots can't be read and aren't searched (details on that page).

After reopening the content, the engine measures the trigger's box and the content's box:

- **They touch or overlap** along an edge at least 4px wide: the path runs straight from where the pointer rests, inside the trigger, to a point level with the shared edge, crosses into the content and ends at its center. Every point of it is in one box or the other. Before moving, the engine hit-tests points along the path while the content shows, to check nothing else lies on the way. If the content then vanishes, it is proven not hoverable (failure F95), and the finding is a `violation`.
- **There is a gap**, or something else on the way: the pointer heads for the nearest edge of the content first, like a person, then to its center. If the content vanishes, the finding is `likely`, with the gap in `evidence.data.gapPx`. A gap alone isn't a failure: content that waits for the pointer passes.

After the move, the page's controlled clock moves 1 second forward, so a hide delay that the content should have cancelled when the pointer arrived runs now, without waiting.

With screenshots on, the finding has a crop of the trigger with its content shown.

## How to fix

Keep trigger and popup in one hover area with no gap:

```html
<span class="tip-wrap">
  <button aria-describedby="tip">Shipping details</button>
  <span id="tip" role="tooltip" hidden>Ships in 2 working days.</span>
</span>
```

```js
wrap.addEventListener('mouseenter', show);
wrap.addEventListener('mouseleave', hide); // on the wrapper, not the button
```

Or close after a short delay that is cancelled when the pointer enters the popup.

## WCAG

[SC 1.4.13 Content on Hover or Focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html) (AA), "hoverable": if pointer hover can trigger the content, the pointer can be moved over it without it disappearing.

## Examples

- Barrier: [`fixtures/site/visual/hover-content-not-hoverable.html`](../../../fixtures/site/visual/hover-content-not-hoverable.html)
- Correct pattern: [`fixtures/site/visual/hover-content-not-hoverable-ok.html`](../../../fixtures/site/visual/hover-content-not-hoverable-ok.html)
- Barrier (`violation`): [`fixtures/site/visual/hover-content-bootstrap-tooltip.html`](../../../fixtures/site/visual/hover-content-bootstrap-tooltip.html) (a Bootstrap-style tooltip with no gap, removed on the button's `mouseleave`) and its [correct pattern](../../../fixtures/site/visual/hover-content-bootstrap-tooltip-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-shadow-tooltip.html`](../../../fixtures/site/visual/hover-content-shadow-tooltip.html) (a script tooltip inside a web component, 8px below its button) and its [correct pattern](../../../fixtures/site/visual/hover-content-shadow-tooltip-ok.html)
- Barrier: [`fixtures/site/visual/hover-content-popover.html`](../../../fixtures/site/visual/hover-content-popover.html) (a Popper-style popover 8px away) and its [correct pattern](../../../fixtures/site/visual/hover-content-popover-ok.html), which waits for the pointer
