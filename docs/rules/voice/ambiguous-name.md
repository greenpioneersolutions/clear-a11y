---
id: voice/ambiguous-name
title: Several buttons answer to the same spoken name
engine: engine-voice
wcag: [2.4.6]
tier: needs-review
---

# Several buttons answer to the same spoken name

**Rule:** `voice/ambiguous-name` · **WCAG:** 2.4.6 · **Tier:** `needs-review` · **Engine:** `engine-voice`

## What it catches

Two or more visible buttons on the page with the same accessible name: three "Edit" buttons in an address book, a "Learn more" button on every card, a "Delete" on every row. One finding per group, on the first button, with the number of buttons and all their selectors in the evidence.

Not reported:

- buttons whose visible text is the same but whose accessible names differ (`aria-label="Edit home address"`): saying the longer name reaches each one;
- links: repeated link text is judged by [`at/link-text-generic`](../at/link-text-generic.md), because WCAG 2.4.4 lets the surrounding sentence or list item tell links apart;
- radio buttons, options, tabs and menu items, which repeat by design inside differently labelled groups.

## Who it affects

A voice control user who says "click Edit" is shown numbered choices and has to work out which number belongs to which address. A screen reader user who lists the buttons hears "Edit" three times.

## Tier

`needs-review`: no WCAG criterion requires unique names. Whether the context makes each button's purpose clear ([Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html)) is a judgment call, so a person answers the question in the finding.

## How to fix

Say what each button acts on, in the visible text:

```html
<!-- before -->
<li>Home, 12 Elm Street <button>Edit</button></li>
<!-- after -->
<li>12 Elm Street <button>Edit home address</button></li>
```

Adding the difference only in `aria-label` helps screen reader users, but voice users still say the visible "Edit" and get numbers.

## Examples

- Barrier: [`fixtures/site/voice/ambiguous-name.html`](../../../fixtures/site/voice/ambiguous-name.html)
- Correct pattern: [`fixtures/site/voice/ambiguous-name-ok.html`](../../../fixtures/site/voice/ambiguous-name-ok.html)
