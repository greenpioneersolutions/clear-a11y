---
id: states/selected-color-only
title: Selected or current item shown by colour alone
engine: engine-states
wcag: [1.4.1]
tier: likely
---

# Selected or current item shown by colour alone

**Rule:** `states/selected-color-only` · **WCAG:** 1.4.1 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-states`

## What it catches

The selected tab, the current page in a menu, the current page number or a pressed toggle button that looks different from the items next to it only by its colour.

The states engine reads the page as it loads, before anything is clicked. It looks at two kinds of item:

- items with an ARIA state: `aria-selected="true"`, `aria-current` (any value but `false`) or `aria-pressed="true"`;
- links, buttons, tabs and list items whose class marks them as active (`active`, `selected`, `current`, or a class ending in `-active`, `_selected` and so on), when nothing around them has an ARIA state.

It compares each one with its peers: the other items of the same kind in the same list, tab list or group. An item is reported when, against some peer:

- nothing but colour differs. Its text colour, background colour, border colour or shadow colour changed, but there is no underline, no border or outline that appears or gets wider, no change in weight (a step of 100 or more counts), style, size, font or case, no icon, no `::before` or `::after` marker, and no change in opacity;
- the colours that changed are under 3:1 apart in lightness. [Understanding 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) counts a difference in lightness of 3:1 or more as a cue besides colour, so a white-on-dark "current page" pill on a light page passes.

An item that looks exactly like its peers isn't reported here: nothing visible marks it, which is a different problem from colour. Hidden, disabled, focused and hovered items are skipped. Up to 20 items per page.

## Tier

- `likely` when the item is marked only with a class (no ARIA state) and its peers all look the same: neither people who can't see the colour nor screen reader users can tell which item is selected.
- `needs-review` when the item has an ARIA state, or its peers don't share one look. The ARIA state shows the item is meant to stand out, and screen reader users are told about it. Whether the colour change is the only visible cue people need (the "current section" highlight in a table of contents, say) is for a person to decide. The finding asks.

It is never a `violation`: the engine reads computed styles, not pixels, and can't rule out a cue drawn another way (a background image of a tab shape, for example).

## Who it affects

- People with colour blindness, who may see the selected and the other items in the same colour.
- People with low vision, people using high contrast or forced colours, and anyone on a monochrome screen or in glare.
- When the item has no ARIA state, screen reader users too.

## How to fix

Give the selected or current item a cue that isn't colour, and expose the state:

- an underline, or a thick bottom or side border that only the selected item has;
- bold text, or a tick or other icon;
- a filled background that stands out from the page by 3:1 or more.

```html
<style>
  .site-nav a[aria-current='page'] {
    font-weight: 700;
    border-bottom: 4px solid currentColor;
  }
</style>
<nav class="site-nav" aria-label="Main">
  <a href="/">Home</a>
  <a href="/orders" aria-current="page">Your orders</a>
  <a href="/account">Account</a>
</nav>
```

## Evidence

`evidence.html` is the item. `evidence.data` has how it is marked (`mark`: `aria-selected`, `aria-current`, `aria-pressed` or `class`, and `markValue`), the colour `channels` that differ (`text`, `background`, `border`, `shadow`), their lightness contrast `ratio`, whether the peers look alike (`peersAlike`), the item's and a peer's colours, and the peers' selectors.

`evidence.screenshot` is a crop of the item in colour, with the same crop in grayscale to its right, so a reviewer sees what a person who sees no colour sees (`evidence.data.screenshotGrayscale` is `true`). See [grayscale evidence](chart-color-only.md#grayscale-evidence). `evidence.data.grayscale` has the two colours that differ and the greys they become (`grays`), their contrast (`ratio`) and `survives` (always `false` here: 3:1 or more isn't reported).

## Examples

- Barrier: [`fixtures/site/states/selected-color-only.html`](../../../fixtures/site/states/selected-color-only.html)
- Correct pattern: [`fixtures/site/states/selected-color-only-ok.html`](../../../fixtures/site/states/selected-color-only-ok.html)
