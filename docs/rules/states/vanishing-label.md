---
id: states/vanishing-label
title: Label disappears when someone types
engine: engine-states
wcag: [3.3.2]
tier: likely
---

# Label disappears when someone types

**Rule:** `states/vanishing-label` · **WCAG:** 3.3.2 · **Tier:** `likely` · **Engine:** `engine-states`

## What it catches

The states engine types a value into each empty text field on the page (up to 15 per page) and compares the visible text that says what the field is for, before and after. It reports the field when, after typing:

- no visible text identifies the field any more: not its `<label>` (at any distance), not other text in the field's own group within 48 px of it, and not a button next to it that names what the field takes, and
- before typing, something did: a label drawn inside the field (it fades or hides instead of moving above the field), or the placeholder.

Text counts as visible only if a person can see it: not hidden, not clipped to a pixel (a "visually hidden" label), not transparent, not tiny and not off screen.

These are not reported:

- A floating label that moves above or beside the field on focus or once the field has a value. It stays visible.
- A single search or code field whose button says what it takes ("Search", "Find", "Apply code", "Track order"): the button labels it for sighted users ([G167](https://www.w3.org/WAI/WCAG22/Techniques/general/G167)). Buttons that only name the action ("Subscribe", "Go") don't count.
- A field whose only name is its placeholder (no `<label>`, `aria-label` or `aria-labelledby`). [`at/placeholder-only-label`](../at/placeholder-only-label.md) reports that one already. This rule covers the case `at/placeholder-only-label` can't see: the field has a name for screen readers, from a visually hidden label or `aria-label`, but sighted users only ever see the placeholder.
- Fields that already have a value, and fields that are disabled or read-only.

The tier is `likely`: the engine sees the text go away, but a person may still recognise the field from what they typed or from a heading further away.

The engine never submits the form here. It types into one field at a time, reads the page, then clears the field. The route guard described in the engine README stops any request the page sends while typing from changing data.

WCAG reference: [Understanding SC 3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) asks for labels that stay available while people fill in the form, and lists placeholder-only labels that disappear as a common problem.

## Who it affects

People with memory or attention difficulties, who forget what the field was for halfway through typing. Screen magnifier users, who see one field at a time and rely on the label next to it. Anyone who checks the form before sending it and finds fields with values but no labels.

## How to fix

Keep a visible label on screen while the field has a value. A label above the field is simplest:

```html
<label for="city">Town or city</label> <input id="city" autocomplete="address-level2" />
```

If the design needs a label inside the field, make it float above the field instead of hiding:

```css
.float:has(input:focus) label,
.float:has(input:not(:placeholder-shown)) label {
  top: 0;
  font-size: 0.875em;
}
```

Use the placeholder only for an example, if at all.

## Examples

- Barrier: [`fixtures/site/states/vanishing-label.html`](../../../fixtures/site/states/vanishing-label.html)
- Correct pattern: [`fixtures/site/states/vanishing-label-ok.html`](../../../fixtures/site/states/vanishing-label-ok.html)
