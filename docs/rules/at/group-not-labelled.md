---
id: at/group-not-labelled
title: Radio or checkbox group with no question
engine: engine-at
wcag: [1.3.1, 3.3.2]
tier: likely
---

# Radio or checkbox group with no question

**Rule:** `at/group-not-labelled` · **WCAG:** 1.3.1, 3.3.2 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-at`

## What it catches

A set of radio buttons or checkboxes that answer one question, with no group name. A group is two or more visible radio buttons, or two or more checkboxes, with the same `name` in the same form, or an element with `role="radiogroup"` holding two or more `role="radio"` elements. It has a name when it sits in a `<fieldset>` whose `<legend>` has text, or in an element with `role="group"` or `role="radiogroup"` named by `aria-labelledby`, `aria-label` or `title`.

For a group with no name, the rule looks for the question where people read it: visible text ending up to 48 px above the options, or up to 320 px before them on the same line ("Name: (o) Mr. (o) Mrs."). The options' own labels and the labels of other fields don't count. Then:

- **A question is shown but not tied to the group** (H71, ARIA17): reported under 1.3.1. The relationship people see isn't in the code.
- **No question is shown at all**: reported under 3.3.2. Nothing tells anyone what the options are for.

Checkboxes with different `name`s are not read as a group, and a lone checkbox ("Remember me") never is. Disabled and hidden options are skipped. Up to 10 per page.

## Who it affects

Screen reader users move through a form with Tab or by form field. On a radio button they hear "Yes, radio button, 1 of 2", not the question it answers, unless the group has a name. With no visible question at all, everyone has to guess what "Email", "Phone" and "Post" are for, which is hardest for people with cognitive or memory disabilities.

## Tier

A group name is the expected technique ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), [H71](https://www.w3.org/WAI/WCAG22/Techniques/html/H71), [ARIA17](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA17); [Understanding 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)), but options that each say on their own what is being chosen may be understandable without one. So the tier depends on the options:

- `likely` when the options only make sense with the question: any of them is a bare answer (Yes, No, Mr., Mrs., Weekly, a number, a single letter) or two words or fewer (Red, Next day), or has no visible label.
- `needs-review` when every option reads as a statement on its own ("Email me about offers", "Text me when my order ships"). The finding asks: "Does each option make sense on its own, without the question?"

It is never a `violation`: the check reads the layout, and a person may judge the options clear enough.

## Evidence

`evidence.html` is the group (its fieldset or named element, or the element that holds only its options, or else the first option). `evidence.data` has `kind` (`question-not-linked` or `no-question`), the `question` text found, the `options` and the group `type`.

## How to fix

Put the options in a `<fieldset>` and the question in its `<legend>`:

```html
<!-- before -->
<p>Do you already have an account with us?</p>
<label><input type="radio" name="has-account" value="yes" /> Yes</label>
<label><input type="radio" name="has-account" value="no" /> No</label>

<!-- after -->
<fieldset>
  <legend>Do you already have an account with us?</legend>
  <label><input type="radio" name="has-account" value="yes" /> Yes</label>
  <label><input type="radio" name="has-account" value="no" /> No</label>
</fieldset>
```

When a fieldset doesn't fit the design, name the group from its visible question:

```html
<div role="group" aria-labelledby="contact-question">
  <p id="contact-question">How can we contact you?</p>
  <label><input type="checkbox" name="contact" value="email" /> Email</label>
  <label><input type="checkbox" name="contact" value="phone" /> Phone</label>
</div>
```

## Examples

- Barrier: [`fixtures/site/at/group-not-labelled.html`](../../../fixtures/site/at/group-not-labelled.html) (a question not tied to Yes/No radio buttons, checkboxes with no question, and statement-like options that a person reviews)
- Correct pattern: [`fixtures/site/at/group-not-labelled-ok.html`](../../../fixtures/site/at/group-not-labelled-ok.html)
