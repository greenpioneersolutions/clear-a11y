---
axe: form-field-multiple-labels
title: Form field with more than one label
wcag: [3.3.2]
---

# Form field with more than one label

**Rule:** `static/form-field-multiple-labels` · **WCAG:** 3.3.2 · **Tier:** always `needs-review` (axe asks a person about every field it reports) · **Engine:** `engine-static` (axe-core rule `form-field-multiple-labels`)

## What it catches

A text field, menu or text area with two or more `<label>` elements: several `<label for>` that name its id, a `<label>` wrapped around it as well as one that points at it, or labels nested around it. Labels hidden from everyone are left out. Buttons and hidden inputs aren't checked.

The usual cause is a hint, a format note or an error message written as a second `<label for>` so that clicking it also focuses the field.

axe never reports this rule as a `violation`, because more than one label isn't always a barrier: it depends on the browser and screen reader. It asks whenever two or more labels can reach screen readers. When only one can, it asks too, unless the field's `aria-labelledby` points at that one label.

## Who it affects

Screen reader users. Browsers join all of a field's labels into one name, in document order, but screen readers don't all use that name the same way: some read every label, some only one. People may hear a long run-on name, or only the hint, and miss what the field is for. Voice control users have to say a name that matches what their tool uses, which may not be the label they see.

## How to fix

Give each field one `<label>`. Link a hint or error message with `aria-describedby`, so it is read after the label as a description.

```html
<!-- Before: the hint is a second label -->
<label for="phone">Phone number</label>
<label for="phone" class="hint">We only call if there is a problem with your delivery.</label>
<input id="phone" type="tel" autocomplete="tel" />

<!-- After: one label, and the hint linked as a description -->
<label for="phone">Phone number</label>
<p class="hint" id="phone-hint">We only call if there is a problem with your delivery.</p>
<input id="phone" type="tel" autocomplete="tel" aria-describedby="phone-hint" />
```

A short hint can also go inside the one `<label>`, in a `<span>`. Then it is part of the field's name, so keep it brief.

**React:** write `htmlFor` instead of `for`, and `aria-describedby` as it is. A form library's field component that renders its own `<label>` shouldn't also get one from the page. **Vue:** the same as HTML.

## Correct pattern

A phone field with one label and its hint linked as a description.

```html
<form action="#">
  <div class="group">
    <label for="phone">Phone number</label>
    <p class="hint" id="phone-hint">We only call if there is a problem with your delivery.</p>
    <input id="phone" name="phone" type="tel" autocomplete="tel" aria-describedby="phone-hint" />
  </div>
  <button type="submit">Continue</button>
</form>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/checkout/delivery --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/form-field-multiple-labels` no longer fires on that field.

## Examples

- Barrier: [`fixtures/site/static/field-two-labels.html`](../../../fixtures/site/static/field-two-labels.html) (a phone field whose hint is a second `<label for>`)
- Correct pattern: [`fixtures/site/static/form-field-multiple-labels-ok.html`](../../../fixtures/site/static/form-field-multiple-labels-ok.html) (the code above)

## Further reading

- [axe-core rule `form-field-multiple-labels` on Deque University](https://dequeuniversity.com/rules/axe/4.14/form-field-multiple-labels)
- [Understanding SC 3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) (W3C)
- Related rules: [`label`](label.md) for fields with no label, and [`at/hint-not-associated`](../at/hint-not-associated.md) for hints the field doesn't point at
