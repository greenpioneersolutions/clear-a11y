---
id: at/placeholder-only-label
title: Placeholder used as the only label
engine: engine-at
wcag: [3.3.2, 1.3.1, 4.1.2]
tier: likely
---

# Placeholder used as the only label

**Rule:** `at/placeholder-only-label` · **WCAG:** 3.3.2, 1.3.1, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A text field (textbox, searchbox, combobox, spinbutton) whose accessible name comes from its `placeholder` (or `aria-placeholder`) and from nothing else. The engine reads the name source the browser actually used from the accessibility tree, so a field with a `<label>`, `aria-label`, `aria-labelledby` or `title` is never reported. When such a field still shows only its placeholder on screen (its label is visually hidden, or it has only `aria-label`), [`states/vanishing-label`](../states/vanishing-label.md) reports it after typing into it.

axe-core accepts a placeholder as an accessible name, so `engine-static` passes these fields. Human auditors log them, which is why this rule exists.

A single text field next to a button whose text names what the field takes ("Search", "Find a store", "Look up", "Apply code") is not reported: the button labels it for sighted users ([G167](https://www.w3.org/WAI/WCAG22/Techniques/general/G167)), as in W3C ACT rule `e086e5`'s Passed Example 5. The button must sit just after the field (or over its end) or just below it, and the field must be the only text field in its form. A button that names only the action ("Go", "Submit", "Subscribe") doesn't say what to enter, so an email field with a "Subscribe" button and only a placeholder is still reported.

A field with no name at all (no placeholder either) and no visible text beside it is [`at/field-no-label`](field-no-label.md).

It also catches a visible single-choice menu (`<select>`, not `multiple`) with no accessible name and no visible text beside it, where the option it shows ("Choose a topic", "QUICKMENU") is the only hint of what it is for. That option is the menu's placeholder: it is replaced as soon as someone picks another. "Beside" means where a sighted user looks for a label: visible text ending up to 320 px before it on the same line (to its left, or to its right when the menu's text direction is right-to-left), or up to 48 px above it, including a floating label over its top edge. A menu with visible text next to it (`Country: <select>`) is labelled for sighted users and is not reported here; axe's `select-name` still reports its missing accessible name (4.1.2). A native menu that is hidden or moved off screen behind a custom dropdown is skipped.

## Who it affects

- People with memory or attention difficulties: the hint disappears as soon as they start typing, and is gone when they review the form.
- Low-vision users: placeholder text is usually light grey and hard to read.
- Screen reader users: not every screen reader and browser combination reads placeholders reliably, and a menu with no name is announced only as "combo box" and its value.

## Tier

`likely`: the measurement is exact, but whether a placeholder is an adequate label is a matter of interpretation. The W3C [Understanding 3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) asks for labels that stay available; most auditors treat a placeholder-only field as a failure, a few accept it for one-field search forms.

## How to fix

Add a visible label and keep the placeholder for an example at most:

```html
<label for="site-search">Search products</label>
<input id="site-search" type="search" placeholder="e.g. trail shoes" />
```

For a menu, label it too, instead of relying on its first option:

```html
<label for="topic">Topic</label>
<select id="topic" name="topic">
  <option value="">Choose a topic</option>
  <option value="music">Music</option>
</select>
```

## Examples

- Barrier: [`fixtures/site/at/placeholder-only-label.html`](../../../fixtures/site/at/placeholder-only-label.html), [`fixtures/site/static/form-missing-label.html`](../../../fixtures/site/static/form-missing-label.html) and, for a menu, [`fixtures/site/at/select-option-only-label.html`](../../../fixtures/site/at/select-option-only-label.html)
- Correct pattern: [`fixtures/site/at/placeholder-only-label-ok.html`](../../../fixtures/site/at/placeholder-only-label-ok.html), [`fixtures/site/at/select-option-only-label-ok.html`](../../../fixtures/site/at/select-option-only-label-ok.html) and, for a search field with a "Search" button (G167), [`fixtures/site/at/field-no-label-ok.html`](../../../fixtures/site/at/field-no-label-ok.html)
