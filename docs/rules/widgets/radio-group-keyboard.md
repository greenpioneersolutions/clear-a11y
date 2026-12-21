---
id: widgets/radio-group-keyboard
title: Radio groups work with the keyboard and expose the checked option
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Radio groups work with the keyboard and expose the checked option

**Rule:** `widgets/radio-group-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` or `needs-review` (Tab-only) · **Engine:** `engine-widgets`

## What it catches

Custom radio groups: `role="radiogroup"` containing `role="radio"` elements (native `<input type="radio">` elements work with the keyboard and are skipped). The engine focuses the group's Tab stop (the checked radio, or the first one in the Tab sequence), presses Down Arrow twice and Space, and records the focused radio, which radios have `aria-checked="true"`, and the radios' `class`/`style`.

## Who it affects

Keyboard users can't choose an option they can't reach: with one Tab stop and dead arrow keys, only the first option is ever selectable. Screen reader users hear the wrong choice when the checked look moves but `aria-checked` doesn't.

## Tier

- `violation`, WCAG [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html): no radio is in the Tab sequence; or some radios are not, and the arrow keys and Space change neither focus nor the checked radio.
- `violation`, WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html): the keys change which radio looks checked while `aria-checked` stays the same.
- `needs-review`: every radio is its own Tab stop and the arrow keys do nothing (operable, but not the APG radio group pattern).

## How to fix

Use native radio buttons with the same `name` when you can. For custom radios, keep one Tab stop (the checked radio), move focus and check the next or previous radio on the arrow keys, check the focused radio on Space, and style the checked state from `[aria-checked='true']`:

```html
<div role="radiogroup" aria-labelledby="delivery-label">
  <div role="radio" aria-checked="true" tabindex="0">Standard, free</div>
  <div role="radio" aria-checked="false" tabindex="-1">Express, £4.99</div>
</div>
```

See the [APG radio group pattern](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).

## Examples

- Barrier: [`fixtures/site/widgets/radio-group-keyboard.html`](../../../fixtures/site/widgets/radio-group-keyboard.html)
- Correct pattern: [`fixtures/site/widgets/radio-group-keyboard-ok.html`](../../../fixtures/site/widgets/radio-group-keyboard-ok.html)
- Barrier (4.1.2: stale `aria-checked`; 2.1.1: a broken roving tabindex leaves no Tab stop): [`fixtures/site/widgets/radio-group-state.html`](../../../fixtures/site/widgets/radio-group-state.html)
- Correct pattern: [`fixtures/site/widgets/radio-group-state-ok.html`](../../../fixtures/site/widgets/radio-group-state-ok.html)
