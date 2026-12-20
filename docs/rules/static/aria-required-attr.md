---
axe: aria-required-attr
title: Role without the state it needs
wcag: [4.1.2]
---

# Role without the state it needs

**Rule:** `static/aria-required-attr` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is always sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-required-attr`)

## What it catches

An element with a `role` attribute that leaves out an ARIA attribute the role can't work without. Some roles describe a control that is always in some state: a checkbox is ticked or not, a slider has a value. When you give an element one of these roles, you also take on the job of telling assistive technology the current state, because the browser has no way to work it out.

The roles axe checks, and what each one needs:

| Role                                               | Needs                            |
| -------------------------------------------------- | -------------------------------- |
| `checkbox`, `switch`, `radio`                      | `aria-checked`                   |
| `menuitemcheckbox`, `menuitemradio`                | `aria-checked`                   |
| `combobox`                                         | `aria-expanded`, `aria-controls` |
| `slider`, `scrollbar`, `meter`                     | `aria-valuenow`                  |
| `separator` (only when it can take focus)          | `aria-valuenow`                  |
| `heading` (on an element that isn't `<h1>`-`<h6>`) | `aria-level`                     |

The usual causes are a custom checkbox or toggle built from a `<div>` or `<span>` that shows its state with a CSS class only, a slider whose script moves the thumb but never writes a value, and `role="heading"` on a `<div>` without a level.

Some cases axe leaves alone:

- Only the `role` attribute is checked. A native element that already reports its state passes: `<input type="checkbox" role="switch">` gets its checked state from the input.
- A combobox that is collapsed (`aria-expanded="false"`) passes without `aria-controls`. Once it says it is expanded, it needs `aria-controls` pointing at its popup.
- A slider with `aria-valuetext` passes without `aria-valuenow`. Give it both anyway: some screen readers read the number.

This rule checks that the attribute is there, not that it stays correct. Clear A11Y's [`states/expanded-state-mismatch`](../states/expanded-state-mismatch.md) presses controls and checks that `aria-expanded` follows what is shown, and [`aria-valid-attr-value`](aria-valid-attr-value.md) checks that the value is one the attribute accepts. Engine-at keeps the same table of required states but leaves these roles to axe, so you get one finding, not two.

## Who it affects

Screen reader users. A custom checkbox without `aria-checked` is announced as "checkbox" and nothing more, so they can't tell whether they have agreed to the terms or signed up for a newsletter, even though everyone else sees a tick. A slider without a value is announced with no position, and a combobox without `aria-expanded` doesn't say whether its list is open. Voice control and switch users who rely on the same accessibility information get the same gap.

## How to fix

First, check whether a native element does the job. `<input type="checkbox">`, `<input type="range">`, `<select>` and `<h2>` report their state and level for you, with no ARIA to keep in sync.

When you do need the custom role, add the attribute from the table above, with a starting value, and update it in the same script that changes the look:

```html
<!-- Before -->
<div class="checkbox" role="checkbox" tabindex="0">Send me the weekly newsletter</div>

<!-- After -->
<div class="checkbox" role="checkbox" aria-checked="false" tabindex="0">
  Send me the weekly newsletter
</div>
```

Style the control from the attribute, for example `.checkbox[aria-checked='true']::before`, rather than from a separate class. Then the look and what assistive technology hears can't drift apart.

**React:** keep the state in one place and write it to the attribute: `<div role="checkbox" aria-checked={checked}>`. React writes `"true"` or `"false"`. **Vue 3:** `:aria-checked="checked"` does the same. Many component libraries' checkbox, switch and slider components set these attributes for you; check the rendered HTML if you're not sure.

## Correct pattern

A custom checkbox that starts with `aria-checked="false"`. One function flips the state, and both a click and the Space key call it. The page styles the tick from `[aria-checked='true']`.

```html
<div id="weekly-news" class="checkbox" role="checkbox" aria-checked="false" tabindex="0">
  Send me the weekly newsletter
</div>

<script>
  const box = document.getElementById('weekly-news');
  function toggle() {
    const checked = box.getAttribute('aria-checked') === 'true';
    box.setAttribute('aria-checked', String(!checked));
  }
  box.addEventListener('click', toggle);
  box.addEventListener('keydown', (event) => {
    if (event.key === ' ') {
      event.preventDefault();
      toggle();
    }
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/preferences --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-required-attr` no longer fires on that element. If the control is added or rebuilt by script, scan the page after it appears, and use the control once to check that the state changes.

## Examples

- Barrier: [`fixtures/site/static/checkbox-no-checked-state.html`](../../../fixtures/site/static/checkbox-no-checked-state.html) (a newsletter checkbox that shows a tick with a CSS class but has no `aria-checked`)
- Correct pattern: [`fixtures/site/static/aria-required-attr-ok.html`](../../../fixtures/site/static/aria-required-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-required-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-required-attr)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Checkbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) in the ARIA Authoring Practices Guide (W3C)
- [Roles](https://www.w3.org/TR/wai-aria-1.2/#role_definitions) in WAI-ARIA 1.2 (W3C), where each role lists its required states and properties
- Related Clear A11Y rules: [`aria-valid-attr-value`](aria-valid-attr-value.md), [`states/expanded-state-mismatch`](../states/expanded-state-mismatch.md) and [`at/state-missing`](../at/state-missing.md)
