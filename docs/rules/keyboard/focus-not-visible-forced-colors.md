---
id: keyboard/focus-not-visible-forced-colors
title: Focus indicator disappears in forced colors mode
engine: engine-keyboard
wcag: [2.4.7]
tier: needs-review
---

# Focus indicator disappears in forced colors mode

**Rule:** `keyboard/focus-not-visible-forced-colors` · **WCAG:** 2.4.7 (in forced colors mode) · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

A focus indicator drawn only with a box shadow or a background color, with the outline removed. It shows in normal colors, but in forced colors mode, which Windows turns on with its contrast themes, the browser removes box shadows and repaints backgrounds and text in the user's theme colors. The focused control then looks exactly like the others.

Controls that share one focus style (every button of one kind, every link in a menu) get one finding, which lists the others.

## Who it affects

People with low vision, light sensitivity or migraines who use a Windows contrast theme, and anyone else who turns on forced colors, and who use the keyboard or a switch. They can't tell which control is focused, so they can't predict what Enter will do.

## WCAG and tier

[2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) asks for a visible keyboard focus indicator. WCAG is evaluated with the page as the author styled it, without user overrides such as a contrast theme, so a page can have a visible indicator in normal colors and none in forced colors mode. That is why this rule is always `needs-review`, never `violation` or `likely`, and why it is a rule of its own: [`keyboard/focus-not-visible`](focus-not-visible.md) answers for normal colors.

[Technique C40](https://www.w3.org/WAI/WCAG22/Techniques/css/C40) (a two-color focus indicator) is often built with box shadows, which [forced colors mode doesn't draw](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors). [Failure F78](https://www.w3.org/WAI/WCAG22/Techniques/failures/F78) describes styling outlines and borders so the focus indicator can't be seen; removing the outline and relying on a shadow has the same result once the shadow is gone. The question a reviewer answers is whether they can see where focus is with a contrast theme on.

## How to fix

Keep a real outline in the focus style. Forced colors mode keeps outlines and paints them in the theme's color, even an outline whose color is `transparent`. So a box-shadow ring needs only one more line:

```css
.btn:focus-visible {
  box-shadow:
    0 0 0 2px #fff,
    0 0 0 5px #1a1a1a;
  outline: 2px solid transparent; /* invisible in normal colors, drawn in forced colors mode */
  outline-offset: 3px;
}
```

For a style that only swaps colors, draw an outline in forced colors mode:

```css
nav a:focus-visible {
  background: #1a5fb4;
  color: #fff;
}
@media (forced-colors: active) {
  nav a:focus-visible {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
```

To check by hand, turn on a contrast theme in Windows settings (Accessibility > Contrast themes), or emulate `forced-colors: active` in Chrome or Edge DevTools (Rendering panel), and Tab through the page.

## How it's detected

During the focus walk, `keyboard/focus-not-visible` measures each stop's indicator with two screenshots (focused and blurred). For a stop whose indicator showed, the engine also reads, while it has focus, whether it draws an outline (style not `none` and width above 0, any color) and whether it or its `::before` or `::after` has a box shadow or a background color that isn't transparent.

A stop that draws no outline and has a box shadow or a background color is measured once more with `forced-colors: active` emulated (`page.emulateMedia`, Chromium). The engine first checks that the page now matches `(forced-colors: active)`; if the browser didn't apply it, the page view is listed in `incompletePages` with reason `incomplete` for this rule. The measurement is the same as in normal colors: the padded crop, then the whole viewport when the crop shows no change. When no pixel changes, the stop is reported. The emulation is switched off right after, and focus is left on the stop so the walk carries on.

The extra cost is bounded: one stop per focus style is checked, only styles that are candidates as above, and at most `keyboard.focusVisibleForcedColorsMaxStops` styles per page state (default 8; `0` turns the check off). When more candidate styles were left, the page view is listed in `incompletePages` with reason `cap` for this rule.

The evidence holds the three-panel screenshot taken in forced colors mode (without focus, with focus, changed pixels), `evidence.data.forcedColors: "active"`, `evidence.data.indicatorCss` (`outline`, `shadow`, `background`), the changed pixel counts, and `evidence.data.sameStyle` with the other stops that share the style.

## Limitations

- Only stops whose indicator showed in normal colors are checked. A stop with no indicator at all is already a [`keyboard/focus-not-visible`](focus-not-visible.md) finding.
- A focus style that only changes a border's color also disappears in forced colors mode (both colors become the theme's), but it isn't checked unless the stop has a box shadow or a background color too.
- Only "nothing changes" is reported. A change that becomes faint in forced colors mode is not.
- Chromium's emulation uses one built-in theme. Real contrast themes differ in colors, but they drop box shadows and author colors the same way.
- Stops inside an iframe are not checked.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-not-visible-forced-colors.html`](../../../fixtures/site/keyboard/focus-not-visible-forced-colors.html) (buttons with a box-shadow ring, and menu links that only swap colors)
- Correct pattern: [`fixtures/site/keyboard/focus-not-visible-forced-colors-ok.html`](../../../fixtures/site/keyboard/focus-not-visible-forced-colors-ok.html) (the same ring with a transparent outline, and an outline under `@media (forced-colors: active)`)
