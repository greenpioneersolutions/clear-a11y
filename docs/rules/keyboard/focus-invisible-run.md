---
id: keyboard/focus-invisible-run
title: Tab goes through a run of stops nobody can see
engine: engine-keyboard
wcag: [2.4.3]
tier: likely
---

# Tab goes through a run of stops nobody can see

**Rule:** `keyboard/focus-invisible-run` · **WCAG:** 2.4.3 · **Tier:** `likely` · **Engine:** `engine-keyboard`

## What it catches

Two or more Tab presses in a row put focus on elements nobody can see. Typical causes are a closed off-canvas menu that is only moved off the edge of the screen, and carousel slides that are out of view but still hold links. The menu or slides look closed, but their links are still in the Tab order.

## Who it affects

Keyboard-only and switch users press Tab and focus seems to vanish for several presses before it comes back somewhere else on the page. They lose their place and may think the page is broken. Screen magnifier users can't find where focus went.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) asks that focus moves in an order that keeps meaning and operability. A run of stops that can't be seen breaks that: the order sends people through content that, as far as they can tell, isn't there.

Each element in the run is also reported once by [`keyboard/focus-not-visible`](focus-not-visible.md) for [2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html). This rule reports the run as a whole, once, as a problem of order. It claims 2.4.3 only and never adds a second 2.4.7 finding for an element ([decision](../../decisions/2026-12-19-invisible-focus-one-finding.md)).

The tier is `likely`: every stop in the run was measured as out of sight with nothing else on screen changing, but a page could still draw a focus style somewhere the viewport doesn't show.

## How to fix

Take hidden content out of the Tab order while it is hidden. Use `inert` (or `hidden`, or `visibility: hidden`) on a closed menu, drawer or off-screen slide, and remove it when the content opens.

```html
<button id="menu-button" aria-expanded="false" aria-controls="site-drawer">Menu</button>
<nav id="site-drawer" class="drawer closed" aria-label="Site" inert>...</nav>
<script>
  menuButton.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') !== 'true';
    menuButton.setAttribute('aria-expanded', String(open));
    drawer.classList.toggle('closed', !open);
    drawer.inert = !open;
  });
</script>
```

If the content is meant to be reachable while closed, show it when it receives focus, as a skip link does.

## How it's detected

The engine walks the real Tab order and measures each stop for `keyboard/focus-not-visible`. A stop counts as invisible when it is clipped to nothing, off screen, transparent or has no size while it has focus (`invisibleFocusStop`), and nothing else in the viewport changes between focused and unfocused. `detectFocusInvisibleRun` reports each run of at least two such stops in a row, once, on the first stop of the run, with every stop and the reason it is hidden in `evidence.data.stops`. A stop that wasn't measured, or one that is visible, ends the run. A single invisible stop is left to `keyboard/focus-not-visible`.

## Limitations

- Only stops measured for focus visibility count (the first `keyboard.focusVisibleMaxStops`, default 100). Stops behind an open overlay and stops covered by sticky content aren't measured, so they end a run.
- Content hidden in a way the browser scrolls into view when it receives focus (a carousel inside an `overflow: hidden` track) becomes visible on focus and isn't reported here.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-invisible-run.html`](../../../fixtures/site/keyboard/focus-invisible-run.html), and the skip link plus closed menu in [`focus-invisible-stop.html`](../../../fixtures/site/keyboard/focus-invisible-stop.html)
- Correct pattern: [`fixtures/site/keyboard/focus-invisible-run-ok.html`](../../../fixtures/site/keyboard/focus-invisible-run-ok.html)
