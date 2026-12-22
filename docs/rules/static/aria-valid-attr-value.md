---
axe: aria-valid-attr-value
title: ARIA attribute with an invalid value
wcag: [4.1.2]
---

# ARIA attribute with an invalid value

**Rule:** `static/aria-valid-attr-value` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `aria-valid-attr-value`)

## What it catches

An `aria-*` attribute whose value isn't one the attribute accepts. Browsers don't guess what you meant: they usually ignore the value, so the state or relationship you wrote never reaches assistive technology. axe reports a `violation` for:

- a word that isn't one of the attribute's allowed values, such as `aria-expanded="yes"`, `aria-pressed="on"`, `aria-checked="checked"`, `aria-hidden="yes"`, `aria-haspopup="yes"` or `aria-live="loud"`;
- a number attribute with something that isn't a number, such as `aria-valuenow="lots"`;
- an `aria-controls` that points at an id that isn't on the page (unless the control is collapsed or an unselected tab, see below);
- an `aria-errormessage` on a field marked `aria-invalid` that points at a hidden element, or at an element that is never announced (the message needs `role="alert"`, `aria-live="polite"` or `"assertive"`, or to be listed in the field's `aria-describedby` as well).

axe asks a person to check (`needs-review`) when it can't be sure the value is wrong:

- an id in `aria-labelledby`, `aria-describedby` or `aria-errormessage` that isn't on the page, since script may add the element later;
- `aria-current` with a word it doesn't know, which browsers treat as `true`;
- an empty value, which browsers ignore;
- `aria-level` above 6, which some screen readers don't support;
- `aria-controls` on a button with `aria-haspopup`, even when the id exists, because axe can't tell whether it points at the popup or at something inside it.

Clear A11Y settles that last question itself: when every id in `aria-controls` names an element on the page and one of them has the role `aria-haspopup` promises (`listbox`, `menu` for `true` or `menu`, `tree`, `grid` or `dialog`), the question is dropped. A select-only combobox with `aria-haspopup="listbox"` that controls its `role="listbox"` popup is the common case. When an id names nothing (the popup is added only when it opens) or the controlled element is a different kind of popup, the question stays.

An `aria-controls` that points at nothing is not reported while the control is collapsed (`aria-expanded="false"`) or is a tab that isn't selected (`aria-selected="false"`).

This rule checks values, not whether the state is kept up to date. Clear A11Y's [`states/expanded-state-mismatch`](../states/expanded-state-mismatch.md) checks that `aria-expanded` changes when a panel opens, and [`at/state-missing`](../at/state-missing.md) checks for states a widget needs but doesn't have.

## Who it affects

Screen reader users get a different control from the one you built. A mute button with `aria-pressed="yes"` is never announced as pressed, so they can't tell whether notifications are muted. A menu button with `aria-expanded="open"` never says whether the menu is showing, and a status area with `aria-live="loud"` stays silent when its text changes.

## How to fix

Use one of the attribute's allowed values, spelled exactly, in lowercase, and point id references at elements that exist. The values people get wrong most often:

| Attribute                                       | Allowed values                                               |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `aria-expanded`, `aria-selected`, `aria-hidden` | `true`, `false`                                              |
| `aria-pressed`, `aria-checked`                  | `true`, `false`, `mixed`                                     |
| `aria-current`                                  | `page`, `step`, `location`, `date`, `time`, `true`, `false`  |
| `aria-haspopup`                                 | `true`, `false`, `menu`, `listbox`, `tree`, `grid`, `dialog` |
| `aria-live`                                     | `off`, `polite`, `assertive`                                 |
| `aria-invalid`                                  | `true`, `false`, `grammar`, `spelling`                       |

The true/false attributes in the first two rows also accept `undefined`, which means the same as leaving the attribute out.

```html
<!-- Before -->
<button type="button" aria-pressed="yes">Mute notifications</button>

<!-- After -->
<button type="button" aria-pressed="true">Mute notifications</button>
```

When a script changes the state, have it write `"true"` or `"false"` too, not the text it shows on screen.

**React:** pass a boolean and React writes `"true"` or `"false"`: `<button aria-pressed={muted}>`. Don't pass strings such as `"yes"` or `"on"`. **Vue 3:** `:aria-pressed="muted"` also writes `"true"` or `"false"`; use `null` to leave the attribute out.

## Correct pattern

A toggle button and a disclosure button. Each script writes only `"true"` or `"false"`, and `aria-controls` points at a panel that is always on the page, hidden or not.

```html
<p>
  <button type="button" id="mute" aria-pressed="false">Mute notifications</button>
</p>
<p>
  <button type="button" id="filters-toggle" aria-expanded="false" aria-controls="filters">
    Filters
  </button>
</p>
<div id="filters" hidden>
  <label><input type="checkbox" name="in-stock" /> In stock only</label>
</div>

<script>
  const mute = document.getElementById('mute');
  mute.addEventListener('click', () => {
    const pressed = mute.getAttribute('aria-pressed') === 'true';
    mute.setAttribute('aria-pressed', String(!pressed));
  });

  const toggle = document.getElementById('filters-toggle');
  const filters = document.getElementById('filters');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    filters.hidden = open;
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/settings --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-valid-attr-value` no longer fires on that element. If the value is set by script, scan the page again after using the control as well, because a script can write a bad value later.

## Examples

- Barrier: [`fixtures/site/static/aria-invalid-value.html`](../../../fixtures/site/static/aria-invalid-value.html) (a mute toggle with `aria-pressed="yes"`)
- Correct pattern: [`fixtures/site/static/aria-valid-attr-value-ok.html`](../../../fixtures/site/static/aria-valid-attr-value-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-valid-attr-value` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-valid-attr-value)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [States and properties](https://www.w3.org/TR/wai-aria-1.2/#state_prop_def) in WAI-ARIA 1.2 (W3C), which lists every attribute's values
- Related Clear A11Y rules: [`states/expanded-state-mismatch`](../states/expanded-state-mismatch.md) and [`at/state-missing`](../at/state-missing.md)
