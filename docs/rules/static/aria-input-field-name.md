---
axe: aria-input-field-name
title: Custom input without a name
wcag: [4.1.2]
---

# Custom input without a name

**Rule:** `static/aria-input-field-name` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `aria-input-field-name`)

## What it catches

A custom input built with an ARIA role that has no name. axe checks elements with `role="textbox"`, `searchbox`, `combobox`, `listbox`, `slider` or `spinbutton` that aren't native form fields, such as a `<div contenteditable>` message box, a `<div>` slider or a `<ul>` list of options. They pass with a non-empty `aria-label`, an `aria-labelledby` that points at text, or a `title`.

Common causes:

- text next to the field that looks like a label but isn't connected to it;
- a `<label>` element used for a `<div>`. `<label>` only names native fields (`<input>`, `<select>`, `<textarea>` and a few others), so `<label for="...">` pointing at a `<div>`, or wrapped around one, does nothing;
- placeholder text, including `aria-placeholder`, which isn't a name.

axe asks a person to check (`needs-review`) when the element has a name but sits inside a `<label>` whose text the name leaves out, for example `aria-label="Notes"` inside a label that says "Message". The label doesn't name the element, so axe can't tell which word people are meant to use.

Native fields aren't checked here: `<input>`, `<select>` and `<textarea>` are covered by [`label`](label.md) and [`select-name`](select-name.md). axe also skips a `combobox` that contains a native `<input>` (the input is checked instead) and a `listbox` that is the popup of a combobox.

## Who it affects

Screen reader users hear "edit text" or "slider" with no name, so they don't know what to type or what the value is for. Voice control users can't say the field's name to move to it, and anyone using an autofill or form-filling tool gets nothing to match against.

## How to fix

If you can, use a native field with a `<label>`. A `<textarea>` does everything most custom text boxes do, and the label works with no ARIA:

```html
<label for="gift-message">Gift message</label> <textarea id="gift-message"></textarea>
```

When you need the custom element, name it with `aria-labelledby` pointing at the visible label, so the name and what people see match:

```html
<!-- Before -->
<span class="label">Gift message</span>
<div class="field" role="textbox" contenteditable="true" aria-multiline="true"></div>

<!-- After -->
<span class="label" id="gift-message-label">Gift message</span>
<div
  class="field"
  role="textbox"
  contenteditable="true"
  aria-multiline="true"
  aria-labelledby="gift-message-label"
></div>
```

Use `aria-label` only when there's no visible label to point at, and keep it close to what people see.

**React:** `aria-labelledby` is written the same in JSX. Generate the id with `useId()` so two copies of the component don't share it. **Vue 3.5+:** `useId()` does the same.

## Correct pattern

A gift message field built from a `<div>` with `role="textbox"`, named by the visible text above it through `aria-labelledby`.

```html
<span class="label" id="gift-message-label">Gift message</span>
<div
  id="gift-message"
  class="field"
  role="textbox"
  contenteditable="true"
  aria-multiline="true"
  aria-labelledby="gift-message-label"
></div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/checkout/gift --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-input-field-name` no longer fires on that element. If the field is added by script (for example a rich-text editor), scan the page after it has loaded.

## Examples

- Barrier: [`fixtures/site/static/custom-field-no-name.html`](../../../fixtures/site/static/custom-field-no-name.html) (a gift message box built from a `<div>`, with unconnected text above it)
- Correct pattern: [`fixtures/site/static/aria-input-field-name-ok.html`](../../../fixtures/site/static/aria-input-field-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-input-field-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-input-field-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Providing accessible names and descriptions](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/) in the ARIA Authoring Practices Guide (W3C)
- [ACT rule: Form field has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/e086e5/proposed/) (W3C)
- Related Clear A11Y rules: [`label`](label.md), [`select-name`](select-name.md) and [`at/placeholder-only-label`](../at/placeholder-only-label.md)
