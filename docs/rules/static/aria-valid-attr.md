---
axe: aria-valid-attr
title: ARIA attribute name that doesn't exist
wcag: [4.1.2]
---

# ARIA attribute name that doesn't exist

**Rule:** `static/aria-valid-attr` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-valid-attr`)

## What it catches

An attribute that starts with `aria-` but isn't an ARIA attribute. Browsers ignore it, so whatever it was meant to say never reaches assistive technology. The usual cause is a typo or a made-up name:

- `aria-labeledby` (one "l") for `aria-labelledby`;
- `aria-describeby` for `aria-describedby`;
- `aria-expaned` or `aria-expand` for `aria-expanded`;
- `aria-hiden` for `aria-hidden`;
- `aria-role="button"` for `role="button"`;
- a made-up name, such as `aria-text` or `aria-title`.

Any element with an `aria-*` attribute is checked, except elements hidden from screen readers. axe only checks the name; a value the attribute doesn't accept is [`aria-valid-attr-value`](aria-valid-attr-value.md), and a real attribute on a role that doesn't support it is [`aria-allowed-attr`](aria-allowed-attr.md).

## Who it affects

Screen reader users miss what the attribute was meant to tell them. A "Filters" button with `aria-expaned="false"` is announced as a plain button, never as collapsed or expanded, so they don't know a panel opened below it. A misspelled `aria-labeledby` leaves a field or region without its name, and a misspelled `aria-hiden` leaves a decorative icon read aloud.

## How to fix

Correct the spelling. Copy attribute names from the WAI-ARIA list rather than typing them from memory, and let your editor or linter check them (for example `eslint-plugin-jsx-a11y`'s `aria-props` rule in React projects).

```html
<!-- Before: "aria-expaned" isn't an attribute, so the state is lost -->
<button type="button" aria-expaned="false" aria-controls="filters">Filters</button>

<!-- After -->
<button type="button" aria-expanded="false" aria-controls="filters">Filters</button>
```

The attributes people misspell most often:

| Written           | Correct            |
| ----------------- | ------------------ |
| `aria-labeledby`  | `aria-labelledby`  |
| `aria-describeby` | `aria-describedby` |
| `aria-expaned`    | `aria-expanded`    |
| `aria-hiden`      | `aria-hidden`      |
| `aria-role`       | `role`             |

**React:** JSX keeps `aria-*` names as they are in HTML, hyphens and all, so the spelling is the same. TypeScript doesn't check hyphenated JSX attributes, so a typo compiles without a warning; the `aria-props` lint rule catches it. **Vue:** the same as HTML.

## Correct pattern

A disclosure button with `aria-expanded` spelled correctly. The script writes `"true"` or `"false"`, and `aria-controls` points at the panel it opens.

```html
<p>
  <button type="button" id="filters-toggle" aria-expanded="false" aria-controls="filters">
    Filters
  </button>
</p>
<div id="filters" hidden>
  <label><input type="checkbox" name="in-stock" /> In stock only</label>
</div>
<script>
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
clear-a11y scan http://localhost:3000/search --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-valid-attr` no longer fires on that element. Once the name is right, axe checks its value with `aria-valid-attr-value`, so scan for both.

## Examples

- Barrier: [`fixtures/site/static/aria-attr-misspelled.html`](../../../fixtures/site/static/aria-attr-misspelled.html) (a "Filters" button with `aria-expaned`)
- Correct pattern: [`fixtures/site/static/aria-valid-attr-ok.html`](../../../fixtures/site/static/aria-valid-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-valid-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-valid-attr)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [States and properties](https://www.w3.org/TR/wai-aria-1.2/#state_prop_def) in WAI-ARIA 1.2 (W3C), the full list of attribute names
- Related Clear A11Y rules: [`at/expanded-state-missing`](../at/expanded-state-missing.md) and [`states/expanded-state-mismatch`](../states/expanded-state-mismatch.md)
