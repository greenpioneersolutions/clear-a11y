---
id: keyboard/focus-indicator-contrast
title: Focus indicator contrast too low
engine: engine-keyboard
wcag: [1.4.11]
tier: likely
---

# Focus indicator contrast too low

**Rule:** `keyboard/focus-indicator-contrast` · **WCAG:** 1.4.11 · **Tier:** `likely` · **Engine:** `engine-keyboard`

## What it catches

A focus indicator you styled yourself (an outline, ring, border or background that appears when a control receives keyboard focus) whose color is too close to the colors next to it. Common examples:

- a light-gray ring on a white page around a white button;
- a dark-gray ring on a dark header or footer;
- a focus style that turns a field's dark border light gray, so the focused field looks fainter than the others.

The engine measures the pixels that change on focus against the fill inside the control and the background outside it, and reports the indicator when it has less than 3:1 against both. The finding gives the colors and the ratios.

## Who it affects

People with low vision, and anyone using a screen in bright light, can't see a faint ring, so they lose track of which control has keyboard focus. Sighted keyboard-only and switch users depend on that ring to know what Enter or Space will do.

## WCAG and tier

[1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA) asks for at least 3:1 contrast against adjacent colors for the visual information needed to identify a control's state, and focus is a state. The Understanding document's section "Relationship with Focus Visible" says the visual focus indicator "must have sufficient contrast against the adjacent background when the component is focused". An indicator outside the control needs to contrast with the background the control is on; one inside the control needs to contrast with the colors inside it; and when an indicator is partly inside and partly outside, either part can provide the contrast. The same document exempts the browser's default focus style when the author didn't change it.

It's `likely`, not `violation`, because the engine measures one crop: another part of the indicator (an underline, a change of text color, a ring drawn on a container outside the crop) could still give the contrast, and whether the parts it measured are the whole indicator is a judgment.

[2.4.13 Focus Appearance](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html) (AAA) adds a size and a 3:1 change between the focused and unfocused states. This rule doesn't test it and doesn't cite it in findings. Its Understanding document is still a useful, informative read on two-color indicators (technique C40), which this rule accepts as described below. [2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) (AA) is [`keyboard/focus-not-visible`](focus-not-visible.md)'s criterion.

## How to fix

Pick a ring color with at least 3:1 contrast against the background the control sits on. If the ring is drawn inside the control (a negative `outline-offset`), make it contrast with the control's fill instead.

```css
/* On a white page: about 6.4:1. */
button:focus-visible {
  outline: 3px solid #1a5fb4;
  outline-offset: 2px;
}

/* On a dark band: a light ring, about 13:1 against #1a1a1a. */
.band a:focus-visible {
  outline: 3px solid #ffd43b;
  outline-offset: 2px;
}
```

When one component sits on light and dark backgrounds, a two-color ring contrasts with both:

```css
.card:focus-visible {
  outline: 2px solid #fff;
  box-shadow: 0 0 0 4px #1a1a1a;
}
```

When the focus style changes a field's border, make the focused border darker, not lighter, than the resting one.

## How it's detected

The measurement reuses the crops [`keyboard/focus-not-visible`](focus-not-visible.md#how-its-detected) takes for each measured Tab stop: the element's box padded by 8 px, with keyboard focus and after a blur. `ringContrast(unfocused, focused, box)`:

1. Takes the pixels that changed between the two crops as the indicator.
2. Reads the adjacent colors from the pixels that didn't change: the most common one inside the element's box (its fill) and the most common one in the rest of the crop (the background). A color counts as a fill only when it covers at least a fifth of its side, so the letters of a label never count.
3. Counts the changed pixels whose focused color has at least 3:1 against the fill or the background.

The indicator is reported when at least as many pixels changed as `keyboard/focus-not-visible` asks for (half the element's short side, minimum 6) but fewer than that many reach 3:1 against either side.

Because the count is per pixel, the part of the indicator with the most contrast is the one that counts:

- **Rings with two or more colors.** A light-gray outline with a thin dark line inside it (often an `outline` plus a `box-shadow`) isn't reported when the dark line alone has enough pixels at 3:1. Understanding 1.4.11 ("Relationship with Focus Visible") and Understanding 2.4.7 both treat the indicator as a whole: any part of it with enough contrast is enough.
- **Outline, box shadow or border color.** They're all just the pixels that change on focus, so an `outline`, a `box-shadow` ring and a border that changes color are measured the same way.
- **Anti-aliased edges.** The blended pixels at rounded corners and soft edges have less contrast than the ring itself. They lower the count a little but don't decide it, and the color in the finding is the ring's most common changed color, not an edge pixel.
- **Rings partly off the screen.** Only the part of the crop inside the viewport is measured. The visible sides decide; when too few ring pixels are on the screen to count as an indicator, nothing is reported here and `keyboard/focus-not-visible` decides. Unlike `keyboard/focus-not-visible`, this doesn't compare a pixel with its own color before focus: Understanding 1.4.11 notes that the criterion "does not directly compare the focused and unfocused states". So a style that turns a dark border light gray is reported here even though the change itself is easy to see.

When it reports a stop, `keyboard/focus-not-visible` asks nothing about that stop. Stops that share a focus style are one finding, on the first of them, with the others in `evidence.data.sameStyle`.

`evidence.data` has `ringColor` (the most common changed color), `insideColor` and `outsideColor` (null when no fill could be read), `insideContrast` and `outsideContrast` (rounded down to two decimals), `changedPixels`, `contrastingPixels`, the `clip`, and `focusStyleRules` (the author CSS behind the focus style, when the DevTools protocol read it). The screenshot shows the crop without focus, with focus, and the changed pixels.

## Limitations

- **The browser's own ring is left alone.** A stop whose computed `outline-style` is `auto` while focused has the ring the browser draws, which 1.4.11 exempts. An author who sets `outline: auto` gets the same treatment.
- Only Tab stops are measured. The items arrow keys move to inside widgets, stops inside iframes, and changes that only move content are left to `keyboard/focus-not-visible`.
- When the control sits on a picture or a gradient, or the whole crop changes, no background color covers enough of the crop to be read, and nothing is reported.
- The fill and the background are the most common colors on each side. A ring that is next to a third color (for example the control's own dark border) is measured against the fill and the background only, so a ring that only contrasts with that border can be reported. The rule takes the more lenient reading for a ring on the border itself: Understanding 1.4.11 asks a border-replacing indicator to contrast with both sides, and this rule asks for either.
- The measurement samples stops like `keyboard/focus-not-visible` (two per focus style), so a style that sits on a different background further down the page can be missed.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-ring-contrast.html`](../../../fixtures/site/keyboard/focus-ring-contrast.html) (a light-gray ring on white buttons, a dark-gray ring on a dark band, a field border that turns light gray), [`focus-low-contrast.html`](../../../fixtures/site/keyboard/focus-low-contrast.html) (a 1 px light-gray outline on links)
- Correct pattern: [`fixtures/site/keyboard/focus-ring-contrast-ok.html`](../../../fixtures/site/keyboard/focus-ring-contrast-ok.html) (a dark-blue ring, a white ring inside a dark-blue button, a two-tone ring whose light-gray outline has a near-black line inside it, a yellow ring on a dark band, a field border that turns dark blue)
