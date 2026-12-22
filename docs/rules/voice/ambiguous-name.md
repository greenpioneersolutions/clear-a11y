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

Two or more visible buttons on the page with the same accessible name: three "Edit" buttons in an address book, a "Learn more" button on every card, a "Delete" on every row. Links with the same name as one of those buttons join the group, because "click Edit" reaches them too. One finding per group, on the first button. The evidence lists every control in the group (up to 20) with its selector, role and accessible name (`evidence.data.matchedControls`, beside the selectors in `evidence.data.controls`), the number of buttons and links (`roleCounts`), and whether a button repeats (`sameRoleRepeats`). The HTML report lists them by role and name, for example `button “Edit” #edit-1`.

### Role

Some voice software lets the user say the control type with the name: "click Edit button" or "click Edit link". The rule takes that into account:

- **Two or more buttons share the name** (with or without links): saying "click Edit button" still gives numbered choices. Confidence 0.5. Toggle buttons and pop-up buttons count as buttons, because that is what the user sees.
- **One button shares its name only with links**, such as a "Checkout" link in the header and a "Checkout" button under the basket: "click Checkout button" picks out the button in software that accepts the control type, but software that matches the name alone still shows numbers. The finding is asked with lower confidence (0.3).

Not reported:

- buttons whose visible text is the same but whose accessible names differ (`aria-label="Edit home address"`): saying the longer name reaches each one;
- links with no button of the same name: repeated link text is judged by [`at/link-text-generic`](../at/link-text-generic.md), because WCAG 2.4.4 lets the surrounding sentence or list item tell links apart;
- radio buttons, checkboxes, options, tabs and menu items, which repeat by design inside differently labelled groups.

## Who it affects

A voice control user who says "click Edit" is shown numbered choices and has to work out which number belongs to which address. A screen reader user who lists the buttons hears "Edit" three times.

## Tier

`needs-review` in both cases: no WCAG criterion requires unique names. Whether the context makes each button's purpose clear ([Understanding 2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html)) is a judgment call, so a person answers the question in the finding.

## How to fix

Say what each button acts on, in the visible text:

```html
<!-- before -->
<li>Home, 12 Elm Street <button>Edit</button></li>
<!-- after -->
<li>12 Elm Street <button>Edit home address</button></li>
```

Adding the difference only in `aria-label` helps screen reader users, but voice users still say the visible "Edit" and get numbers.

When a link and a button share a name, name each for where it goes or what it does, such as a "View basket" link in the header and a "Go to checkout" button under the basket.

## Examples

- Barrier: [`fixtures/site/voice/ambiguous-name.html`](../../../fixtures/site/voice/ambiguous-name.html)
- Barrier, roles differ (a link and a button both named "Checkout"): [`fixtures/site/voice/ambiguous-name-roles.html`](../../../fixtures/site/voice/ambiguous-name-roles.html)
- Correct pattern: [`fixtures/site/voice/ambiguous-name-ok.html`](../../../fixtures/site/voice/ambiguous-name-ok.html)
