---
id: widgets/slider-keyboard
title: Sliders work with the keyboard and expose their value
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Sliders work with the keyboard and expose their value

**Rule:** `widgets/slider-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` or `needs-review` (Home and End) · **Engine:** `engine-widgets`

## What it catches

Custom sliders: elements with `role="slider"` (a native `<input type="range">` already works with the keyboard and is skipped). The engine focuses the slider, presses Right Arrow, Up Arrow, Home and End, and after each key records `aria-valuenow`, `aria-valuetext` and where the slider and its thumb are drawn.

## Who it affects

Keyboard and switch users can only set a mouse-only slider by guessing a click position they can't make. Screen reader users hear the old value when the thumb moves but `aria-valuenow` doesn't, or when `aria-valuetext` keeps its old words: screen readers read `aria-valuetext` in place of the number.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): the slider is not in the Tab sequence; or it can be focused but none of the keys changes its value or moves its thumb.
- `violation`, WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): the keys move the thumb on screen while `aria-valuenow` stays the same; or `aria-valuenow` reaches both `aria-valuemin` and `aria-valuemax` (and at least three different values) while `aria-valuetext` keeps exactly the same words. Text that groups values into bands ("Low", "Medium", "High") differs between the two ends, so it is not reported.
- `needs-review`: the arrow keys work, but Home or End doesn't jump to `aria-valuemin` or `aria-valuemax` (operable, but not the APG slider pattern).

## How to fix

Use `<input type="range">` when you can. For a custom slider:

```html
<div
  role="slider"
  tabindex="0"
  aria-labelledby="volume-label"
  aria-valuemin="0"
  aria-valuemax="10"
  aria-valuenow="5"
></div>
```

On Right/Up Arrow add one step, on Left/Down Arrow subtract one, on Home and End go to the minimum and maximum, and update `aria-valuenow` (and `aria-valuetext` when a number alone isn't clear, like "5 of 10" or "Medium"). Set both in the same function, so `aria-valuetext` can never fall behind `aria-valuenow`. See the [APG slider pattern](https://www.w3.org/WAI/ARIA/apg/patterns/slider/).

## Examples

- Barrier: [`fixtures/site/widgets/slider-keyboard.html`](../../../fixtures/site/widgets/slider-keyboard.html)
- Correct pattern: [`fixtures/site/widgets/slider-keyboard-ok.html`](../../../fixtures/site/widgets/slider-keyboard-ok.html)
- Barrier (4.1.2: stale `aria-valuenow`, stale `aria-valuetext`): [`fixtures/site/widgets/slider-state.html`](../../../fixtures/site/widgets/slider-state.html)
- Correct pattern: [`fixtures/site/widgets/slider-state-ok.html`](../../../fixtures/site/widgets/slider-state-ok.html)
