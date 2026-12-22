---
id: at/label-duplicate
title: Fields in one form share a label
engine: engine-at
wcag: [2.4.6]
tier: needs-review
---

# Fields in one form share a label

**Rule:** `at/label-duplicate` · **WCAG:** 2.4.6 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Two or more text fields or menus in one form with the same label ("Name" and "Name", "Password" and "Password"), when nothing a person can see tells them apart. Labels are compared after dropping case, accents, the required marker `*`, a trailing colon and "(optional)" or "(required)".

Fields with the same label pass when their context differs:

- They sit in differently named groups: a `<fieldset>` with a `<legend>`, or `role="group"` with a name ("Street" under "Shipping address" and under "Billing address").
- The nearest heading above each one, shown on screen, is different ("Name" under the heading "Shipping" and under "Billing", [ACT cc0f0a](https://www.w3.org/WAI/standards-guidelines/act/rules/cc0f0a/) passed example 5).
- They are in different table rows with their own header ("Quantity" for each product in a basket).
- They are in different forms.

A heading moved off screen, or hidden with a screen-reader-only class, does not count: sighted users and voice control users can't see it (ACT cc0f0a failed example 4). Radio buttons and checkboxes are left out: repeated answers like "Yes" and "No" are normal, and a missing question is [`at/group-not-labelled`](group-not-labelled.md). Labels with no letters or digits are [`at/label-no-text`](label-no-text.md). For buttons with the same name, see [`voice/ambiguous-name`](../voice/ambiguous-name.md).

## Who it affects

- Screen reader users who list the form fields, or move from field to field, hear the same label twice and can't tell which field they are in.
- Voice control users who say "click Name" are shown numbers and have to guess.
- People with cognitive disabilities, who rely on labels to know what each field is for.

## Tier

`needs-review`. [Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) asks that labels describe the purpose of their control. Two identical labels usually fail it, but a layout can still make the difference clear in ways code can't see (two columns side by side under one visible title), so a person answers: "Can people tell from what is shown and announced which field is which?"

## Evidence

`evidence.data.fields` lists the selectors of every field with the label; `groups` and `heading` say the context they share. When the fields sit under different headings that are not shown, `hiddenHeadings` lists them.

In [guided review](../../review.md#titles-headings-and-labels), the panel lists every field of the form with its label, type and fieldset, read from the live page, and marks the fields with the shared label.

## How to fix

Name what sets the fields apart. The finding's fix uses the page: when headings moved off screen already say it, it quotes them.

- Wrap each set of fields in a `<fieldset>` with a visible `<legend>`:

  ```html
  <!-- before -->
  <fieldset>
    <h2 class="visually-hidden">Billing address</h2>
    <label for="bill-name">Name</label> <input id="bill-name" autocomplete="billing name" />
  </fieldset>
  <!-- after -->
  <fieldset>
    <legend>Billing address</legend>
    <label for="bill-name">Name</label> <input id="bill-name" autocomplete="billing name" />
  </fieldset>
  ```

- Or put the difference in the label: "Billing street", "Confirm password".

## Examples

- Barrier: [`fixtures/site/at/label-duplicate.html`](../../../fixtures/site/at/label-duplicate.html)
- Correct pattern: [`fixtures/site/at/label-duplicate-ok.html`](../../../fixtures/site/at/label-duplicate-ok.html)
