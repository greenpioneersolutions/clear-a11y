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

Inside widgets, it checks the items arrow keys move to, not just the stop Tab reaches: the tabs of a tab list, the items of a menu or tree, the cells of a grid, and the option a listbox or combobox marks with `aria-activedescendant` while keyboard focus stays on the list or the input. A tab list that shows a ring only on the selected tab, or a listbox that highlights the active option only under the mouse, is caught there.

Controls that share one focus style (every link in the menu, every button of one kind) get one finding, which lists the others.

## Who it affects

Sighted keyboard-only and switch users can't tell which control is focused, so they can't predict what Enter will do. People with low vision miss faint indicators.

## WCAG and tier

[2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) requires a visible keyboard focus indicator. [1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) asks for 3:1 contrast for the visual information needed to identify the state.

- `violation` when the focused and unfocused screenshots are pixel-identical, both around the element and across the whole viewport. That is deterministic.
- `likely` when Tab lands on an element that is clipped to nothing, off screen, fully transparent or has no size while it has focus, and nothing in the whole viewport changes. Nobody can see where focus is. It isn't a `violation` because a focus style could still be drawn outside the viewport.
- `needs-review` when something changes but too little or too faintly: fewer changed pixels with at least 3:1 contrast than half the element's short side (minimum 6). WCAG 2.4.7 has no minimum size or contrast, so a human answers "Can you see where focus is on this control?". The message gives how many pixels changed and how many of them changed by 3:1 or more. When the changed pixels are an author-drawn ring with under 3:1 against both the control's fill and the background around it, [`keyboard/focus-indicator-contrast`](focus-indicator-contrast.md) reports it instead (`likely`, 1.4.11, with the measured colors), and this rule asks nothing about that stop.
- `needs-review` when the only change is content moving by a pixel or two. For example, a focus style that swaps a 2 px border for a 1 px border plus a 1 px outline of the same color: the button looks the same and only its label moves. Tagged 2.4.7 only.
- `likely` when an arrow key moves focus, or `aria-activedescendant`, to an item inside a widget and the item looks the same as when it isn't active. It isn't a `violation` because the comparison is between two states of the widget (this item active, then the next one), and a widget could draw its indicator outside the item's box. A weak change there is `needs-review`, with the question "Can you see which item has focus?".
- `needs-review` when focus moves into an iframe and nothing changes on the frame's box. The focus indicator is drawn by the framed page, which may come from another site or not load during an offline scan, so an unchanged box proves nothing. A human answers whether they can see where focus is inside the frame. Not asked when the engine can read the frame's page and it has nothing in its own Tab order (only text and images, like the GDS iframe test pages): Tab then puts focus on the frame's document itself, as on the top page before the first Tab, and there is no control in it whose indicator could be missing (#196). A frame that shows the browser's error page (it didn't load) is still asked about.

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

Inside a widget, style the item arrow keys move to, not only the selected one. For a roving `tabindex`, give every item a `:focus-visible` style. For `aria-activedescendant`, style the element it names (selection that follows focus can share the style):

```css
[role='tab']:focus-visible {
  outline: 3px solid #1a5fb4;
  outline-offset: 2px;
}
[role='option'][aria-selected='true'] {
  background: #1a5fb4;
  color: #fff;
}
```

When the finding names the CSS rule that removes the outline (`evidence.data.focusStyleRules`), start there. In a repo scan that runs the app, `evidence.data.cssSource` gives the file and line of that rule in your repo when it can be found (see [Repo scanning](../../repo-scanning.md#css-rules-the-stylesheet-line)).

## How it's detected

For each measured stop of the Tab walk, the engine takes a screenshot of the element's box padded by 8 px while it has keyboard focus, blurs it, and takes the same crop again. Transitions, animations and the text caret are disabled first, and the mouse is parked at (0, 0). `focusChange(unfocused, focused)` counts changed pixels and how many have at least 3:1 contrast between their before and after colors. If the crop shows no change at all, the whole viewport is compared too, so indicators drawn on a distant container are not missed. The screenshot shows three panels: the crop without focus, the crop with focus, and the pixels that changed in red (`evidence.data.screenshotFocusPanels: true`). A crop too big for the strip keeps only the focused crop.

**Focus styles.** Each stop gets a focus style signature, read while it has focus: its tag, role and classes, its parent's tag and classes, and the computed outline, box shadow, border, background and text colors and text decoration of the element and its `::before` and `::after`. Together with the region it sits in (a landmark or fixed bar) and how it can be looked at, this is its group. The first two stops of each group are measured. When both show a visible indicator, the rest of the group is skipped: they look the same. A group that failed or gave mixed results keeps being measured while more than a reserve of `keyboard.focusVisibleMaxStops` (default 100) is left, a fifth of it and at most 20, so a style first seen in the footer still gets its two. `evidence.data.unmeasuredStops` counts the stops skipped because their style already showed a visible indicator (`sameStyle`) and because the budget ran out (`budget`).

Stops of one group that fail the same way (same tier, same kind of failure) are one finding, on the first of them ([decision](../../decisions/2026-12-20-focus-visible-style-groups-and-widgets.md)). `evidence.data.sameStyle` gives how many stops it covers and the selectors of the others (up to 10), and the message names them.

**The CSS behind it.** For the first stop of each failing group (up to `keyboard.maxFindingsPerRule` groups), the engine reads the author CSS rules that match the element with `:focus` and `:focus-visible` forced on, through the Chrome DevTools Protocol. `evidence.data.focusStyleRules` lists the rules that set an outline, border or box shadow and either name a focus state or remove the outline, most specific first: selector, declarations, stylesheet URL and line. When the winning rule removes the outline, the message names it, for example ``The outline is removed by `nav a:focus { outline: none }` (site.css, line 12).``. Other browsers skip this.

**Arrow keys inside widgets.** When a stop shows a visible indicator and belongs to a composite widget, the engine checks the items arrow keys move to, up to `keyboard.focusVisibleMaxWidgets` widgets per page state (default 4), once per widget. `compositeMove` decides how: a roving `tabindex` (an item with role `tab`, `menuitem`, `option`, `treeitem`, `gridcell`, `row` or `radio` in a matching container, any control in a `toolbar` or `grid`) or `aria-activedescendant` (the attribute is set, or a combobox controls a popup). The forward key is Right Arrow for tab lists, menubars, toolbars and grids (Left Arrow in right-to-left text) and Down Arrow otherwise, following `aria-orientation` when it is set. Native controls whose value an arrow key would change (`select`, range and number inputs, native radios, text areas) are left alone.

The engine presses the forward key and reads the item that should look focused: the element `aria-activedescendant` names, else the focused element. It takes a screenshot, presses the key again so the next item becomes active, and takes another. The first item's padded box is compared between the two shots, with the next item's padded box left out, so the ring moving next door doesn't count. The comparison uses the same thresholds as Tab stops. Then it presses the back key twice, closes a popup the presses opened with Escape, and puts focus back on the stop, so the walk continues as before. Nothing is reported when the presses didn't move anything, the item moved or scrolled between the shots, or the next item's box covers more than 60% of the crop.

A strong change is checked once more with `isOnlyShift(unfocused, focused)`: every changed pixel's new color must already be within 2 px in the other crop (and the other way round), and the number of pixels that differ from the background must stay about the same. When that holds, nothing was drawn; content only moved, so the stop is `needs-review` with `evidence.data.onlyShift: true`.

Before measuring, `invisibleFocusStop(stop)` sorts each stop as the walk saw it, one tick after Tab reached it:

- **Hidden:** clipped to nothing (`clip`, `clip-path: inset(50%)`, or a parent whose `overflow` leaves no room for it), entirely outside the viewport, `opacity: 0` on it or a parent, or zero width or height. The whole viewport is compared focused and unfocused. When nothing changes, the stop is reported as `likely` with `evidence.data.hidden` (`clipped`, `off-screen`, `transparent` or `no-size`), and the screenshot is the focused viewport. When something changes, for example a visually hidden checkbox whose label shows the focus ring, focus is visible somewhere and nothing is reported.
- **Focus guard:** no accessible name and no bigger than 1 px. Skipped: focus-trap libraries put these around dialogs.
- **Too small:** seen, but under 4 px on a side. Skipped: crops that small can't be compared reliably.
- **Measurable:** everything else, compared as above.

Each element is in at most one finding for being invisible while focused, and only from this rule; stops of one style that are hidden the same way share it. Other rules that meet the same stops don't report them again for that ([decision](../../decisions/2026-12-19-invisible-focus-one-finding.md)). When two or more such stops come in a row, [`keyboard/focus-invisible-run`](focus-invisible-run.md) also reports the run once, as a problem of focus order (2.4.3 only). Findings are added in tier order (`violation`, then `likely`, then `needs-review`), so `keyboard.maxFindingsPerRule` keeps the most certain ones.

## Limitations

- Visible elements smaller than 4 px are skipped; they can't be compared reliably.
- A hidden stop is only reported when nothing in the viewport changes. A page that animates (a video, a GIF) changes the viewport anyway, so hidden stops on it give no finding.
- Stops past `keyboard.focusVisibleMaxStops` are not measured, and a stop whose focus style already showed a visible indicator twice is skipped. A control that shares a style but sits on a different background inside the same region can be missed. Both are sampling: reaching the cap is not reported (ADR 0026, decision 51), but `evidence.data.unmeasuredStops` on the page's findings counts the skipped stops. Run analytics don't count them yet: that needs a field in the run event (a `core` change).
- Arrow keys inside widgets are checked only on a widget whose Tab stop shows its own indicator, and only on the first item the forward key reaches. A widget whose Tab stop has no indicator already has a finding for that stop. The source map from a stylesheet line back to a file in your repo is not done yet.
- Elements that grab focus back when blurred are skipped.
- Stops completely covered by sticky content are reported by `keyboard/focus-obscured` instead.
- Controls that lose focus as soon as Tab reaches them (a script calls `blur()`) are not measured: [`keyboard/focus-removed`](focus-removed.md) reports them (failure F55).
- Inside an iframe, only the frame's box on the parent page is compared, so a missing indicator there is `needs-review`, never `violation`.
- A frame whose page has nothing to focus is not asked about, even when that page scrolls. Keyboard users can scroll it with the arrow keys once Tab puts focus on it, and nothing shows that the frame has focus; browsers draw no indicator for a focused document, and the engine doesn't report that.
- The 3:1 here compares each pixel with its own color before focus. A browser ring painted over a dark border (a blue ring on a black-bordered 10 px dot) changes each pixel by less than 3:1 even though it stands out against the page, so it is asked about. The ring's contrast with the colors next to it is [`keyboard/focus-indicator-contrast`](focus-indicator-contrast.md)'s measurement.
- Stops are measured in normal colors. An indicator drawn only with a box shadow or a background color disappears in forced colors mode (Windows contrast themes); [`keyboard/focus-not-visible-forced-colors`](focus-not-visible-forced-colors.md) asks about those.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-not-visible.html`](../../../fixtures/site/keyboard/focus-not-visible.html), faint outline: [`focus-low-contrast.html`](../../../fixtures/site/keyboard/focus-low-contrast.html), only a shift: [`focus-shift-only.html`](../../../fixtures/site/keyboard/focus-shift-only.html), hidden stops: [`focus-invisible-stop.html`](../../../fixtures/site/keyboard/focus-invisible-stop.html), a style on `:hover` only and an outline cut off by `overflow: hidden`: [`focus-visible-patterns.html`](../../../fixtures/site/keyboard/focus-visible-patterns.html), only the footer's style failing after 56 links: [`focus-style-groups.html`](../../../fixtures/site/keyboard/focus-style-groups.html), tabs and a listbox whose arrow-key items show nothing: [`focus-visible-widgets.html`](../../../fixtures/site/keyboard/focus-visible-widgets.html)
- Correct pattern: [`fixtures/site/keyboard/focus-not-visible-ok.html`](../../../fixtures/site/keyboard/focus-not-visible-ok.html), [`focus-shift-only-ok.html`](../../../fixtures/site/keyboard/focus-shift-only-ok.html), [`focus-invisible-stop-ok.html`](../../../fixtures/site/keyboard/focus-invisible-stop-ok.html), rings drawn with `::after`, a two-color `box-shadow` and an inset outline: [`focus-visible-patterns-ok.html`](../../../fixtures/site/keyboard/focus-visible-patterns-ok.html), widgets: [`focus-visible-widgets-ok.html`](../../../fixtures/site/keyboard/focus-visible-widgets-ok.html), a frame with only text in it: [`frame-text-only-ok.html`](../../../fixtures/site/keyboard/frame-text-only-ok.html)
