---
id: visual/state-change-contrast
title: Checked state or slider value has low contrast
engine: engine-visual
wcag: [1.4.11]
tier: likely
---

# Checked state or slider value has low contrast

**Rule:** `visual/state-change-contrast` · **WCAG:** 1.4.11 · **Tier:** `likely` · **Engine:** `engine-visual`

## What it catches

A custom checkbox, radio button or switch whose checked state is shown only by a faint change, or a custom slider whose thumb barely stands out from its track. A common case: a checked box that only turns light gray (`#e8e8e8` on a white box, about 1.2:1), while its border is perfectly clear.

## Who it affects

People with low vision, and anyone on a dim or glare-affected screen. They can see the box but can't tell whether it is checked, or where a slider is set.

## How it's measured

Only native controls the page draws itself are measured: `<input type="checkbox">`, `type="radio"` and `type="range"` with `appearance: none`, and visually hidden checkboxes and radio buttons drawn by another element (see [`visual/non-text-contrast`](non-text-contrast.md) for how that box is found). Controls the browser draws are exempt.

The engine scrolls the control into view, blurs it so no focus ring shows, and takes a screenshot of its box with 4px padding. Then it changes the control's state without firing any events: `checked` is flipped (for a radio button, the rest of its group is remembered), or a slider's value is set to its other end. Only the page's CSS redraws it. It takes a second screenshot of the same area and puts every control back as it was.

It compares the two screenshots pixel by pixel within the box and 2px around it. Each pixel that changed is rated by the contrast between its two colors, the "change of contrast" idea engine-keyboard uses for focus indicators. A check mark, a dot, a fill or a moved thumb with at least 3:1 against what was there before gives many strong pixels. The control is reported when at least 6 pixels changed but only a few of them by 3:1 or more: fewer than half the box's shorter side in pixels, with a floor of 4 (9 for an 18px box).

It's `likely`, not `violation`, because the change is made without events. A page that draws the checked state with a script (for example a class set in a change handler) shows no change at all and is not measured. A page that draws a faint change with CSS and the real mark with a script could be reported even though people see the mark.

**Limits.** Custom controls built with ARIA roles (`role="checkbox"`, `role="switch"`), selected tabs, pressed toggle buttons and current links are measured by [`visual/state-indicator-contrast`](state-indicator-contrast.md), which sets their ARIA state instead of `checked`. Informative icons and charts are measured by [`visual/graphic-contrast`](graphic-contrast.md). Measurement assumes device scale factor 1, which is what the runner uses.

## How to fix

Show the state with a mark or fill that has at least 3:1 contrast against the colors next to it.

```css
/* Before: checked only turns light gray, about 1.2:1 against the white box */
input[type='checkbox']:checked {
  background: #e8e8e8;
}
/* After: a dark fill inside a white ring, 6.4:1 */
input[type='checkbox']:checked {
  background: #1a5fb4;
  border-color: #1a5fb4;
  box-shadow: inset 0 0 0 4px #fff;
}
```

For a slider, give the thumb at least 3:1 against the track and the page, or a ring that does.

## WCAG

[SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA): visual information required to identify user interface components and states has at least 3:1 contrast against adjacent colors.

## Examples

- Barrier: [`fixtures/site/visual/state-change-contrast.html`](../../../fixtures/site/visual/state-change-contrast.html)
- Correct pattern: [`fixtures/site/visual/state-change-contrast-ok.html`](../../../fixtures/site/visual/state-change-contrast-ok.html)
- Barrier, a slider whose thumb barely stands out from its track (also reported by `visual/non-text-contrast`): [`fixtures/site/visual/non-text-contrast-slider.html`](../../../fixtures/site/visual/non-text-contrast-slider.html)
- Correct pattern, a slider with a clear thumb: [`fixtures/site/visual/non-text-contrast-slider-ok.html`](../../../fixtures/site/visual/non-text-contrast-slider-ok.html)
