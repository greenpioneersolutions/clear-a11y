---
id: keyboard/focus-not-visible
title: Focus indicator not visible
engine: engine-keyboard
wcag: [2.4.7]
tier: violation
---

# Focus indicator not visible

**Rule:** `keyboard/focus-not-visible` · **WCAG:** 2.4.7 (and 1.4.11 for faint indicators) · **Tier:** `violation`, `likely` or `needs-review` · **Engine:** `engine-keyboard`

## What it catches

Nothing on screen changes, or almost nothing, when a control receives keyboard focus. The usual cause is `outline: none` with no replacement style.

It also catches focus that lands on something nobody can see: a skip link that stays visually hidden when it has focus, or the links of a closed off-canvas menu that are still in the Tab order.

## Who it affects

Sighted keyboard-only and switch users can't tell which control is focused, so they can't predict what Enter will do. People with low vision miss faint indicators.

## WCAG and tier

[2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) requires a visible keyboard focus indicator. [1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) asks for 3:1 contrast for the visual information needed to identify the state.

- `violation` when the focused and unfocused screenshots are pixel-identical, both around the element and across the whole viewport. That is deterministic.
- `likely` when Tab lands on an element that is clipped to nothing, off screen, fully transparent or has no size while it has focus, and nothing in the whole viewport changes. Nobody can see where focus is. It isn't a `violation` because a focus style could still be drawn outside the viewport.
- `needs-review` when something changes but too little or too faintly: fewer changed pixels with at least 3:1 contrast than half the element's short side (minimum 6). WCAG 2.4.7 has no minimum size or contrast, so a human answers "Can you see where focus is on this control?".
- `needs-review` when the only change is content moving by a pixel or two. For example, a focus style that swaps a 2 px border for a 1 px border plus a 1 px outline of the same color: the button looks the same and only its label moves. Tagged 2.4.7 only.
- `needs-review` when focus moves into an iframe and nothing changes on the frame's box. The focus indicator is drawn by the framed page, which may come from another site or not load during an offline scan, so an unchanged box proves nothing. A human answers whether they can see where focus is inside the frame.

## How to fix

Never remove the outline without a replacement. Any strong change works: outline, box-shadow, background, border. A change that only moves things (a thinner border plus an outline of the same color) doesn't count.

```css
a:focus {
  outline: none;
}
a:focus-visible {
  outline: 3px solid #1a5fb4;
  outline-offset: 2px;
}
```

If an element is hidden on purpose, either show it when it receives focus (a skip link) or take it out of the Tab order while it is hidden (`inert`, `hidden` or `visibility: hidden` on a closed menu):

```css
.skip-link:focus {
  position: absolute;
  top: 8px;
  left: 8px;
  width: auto;
  height: auto;
  clip: auto;
  overflow: visible;
}
```

```html
<nav class="drawer" aria-label="Menu" inert>…</nav>
```

## How it's detected

For each stop of the Tab walk (up to `keyboard.focusVisibleMaxStops`, default 100), the engine takes a screenshot of the element's box padded by 8 px while it has keyboard focus, blurs it, and takes the same crop again. Transitions, animations and the text caret are disabled first, and the mouse is parked at (0, 0). `focusChange(unfocused, focused)` counts changed pixels and how many have at least 3:1 contrast between their before and after colors. If the crop shows no change at all, the whole viewport is compared too, so indicators drawn on a distant container are not missed. The focused crop is attached as the screenshot.

A strong change is checked once more with `isOnlyShift(unfocused, focused)`: every changed pixel's new color must already be within 2 px in the other crop (and the other way round), and the number of pixels that differ from the background must stay about the same. When that holds, nothing was drawn; content only moved, so the stop is `needs-review` with `evidence.data.onlyShift: true`.

Before measuring, `invisibleFocusStop(stop)` sorts each stop as the walk saw it, one tick after Tab reached it:

- **Hidden:** clipped to nothing (`clip`, `clip-path: inset(50%)`, or a parent whose `overflow` leaves no room for it), entirely outside the viewport, `opacity: 0` on it or a parent, or zero width or height. The whole viewport is compared focused and unfocused. When nothing changes, the stop is reported as `likely` with `evidence.data.hidden` (`clipped`, `off-screen`, `transparent` or `no-size`), and the screenshot is the focused viewport. When something changes, for example a visually hidden checkbox whose label shows the focus ring, focus is visible somewhere and nothing is reported.
- **Focus guard:** no accessible name and no bigger than 1 px. Skipped: focus-trap libraries put these around dialogs.
- **Too small:** seen, but under 4 px on a side. Skipped: crops that small can't be compared reliably.
- **Measurable:** everything else, compared as above.

Each element gets one finding for being invisible while focused, and only from this rule. Other rules that meet the same stops don't report them again for that ([decision](../../decisions/2026-12-19-invisible-focus-one-finding.md)). When two or more such stops come in a row, [`keyboard/focus-invisible-run`](focus-invisible-run.md) also reports the run once, as a problem of focus order (2.4.3 only). Findings are added in tier order (`violation`, then `likely`, then `needs-review`), so `keyboard.maxFindingsPerRule` keeps the most certain ones.

## Limitations

- Visible elements smaller than 4 px are skipped; they can't be compared reliably.
- A hidden stop is only reported when nothing in the viewport changes. A page that animates (a video, a GIF) changes the viewport anyway, so hidden stops on it give no finding.
- Stops past `keyboard.focusVisibleMaxStops` are not measured. It is a sampling cap, so reaching it is not reported (ADR 0026, decision 51).
- Elements that grab focus back when blurred are skipped.
- Stops completely covered by sticky content are reported by `keyboard/focus-obscured` instead.
- Controls that lose focus as soon as Tab reaches them (a script calls `blur()`) are not measured: [`keyboard/focus-removed`](focus-removed.md) reports them (failure F55).
- Inside an iframe, only the frame's box on the parent page is compared, so a missing indicator there is `needs-review`, never `violation`.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-not-visible.html`](../../../fixtures/site/keyboard/focus-not-visible.html), faint outline: [`focus-low-contrast.html`](../../../fixtures/site/keyboard/focus-low-contrast.html), only a shift: [`focus-shift-only.html`](../../../fixtures/site/keyboard/focus-shift-only.html), hidden stops: [`focus-invisible-stop.html`](../../../fixtures/site/keyboard/focus-invisible-stop.html)
- Correct pattern: [`fixtures/site/keyboard/focus-not-visible-ok.html`](../../../fixtures/site/keyboard/focus-not-visible-ok.html), [`focus-shift-only-ok.html`](../../../fixtures/site/keyboard/focus-shift-only-ok.html), [`focus-invisible-stop-ok.html`](../../../fixtures/site/keyboard/focus-invisible-stop-ok.html)
