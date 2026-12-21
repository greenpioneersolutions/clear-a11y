---
id: widgets/widget-relationships
title: Widget parts point at the right roles
engine: engine-widgets
wcag: [4.1.2]
tier: violation
---

# Widget parts point at the right roles

**Rule:** `widgets/widget-relationships` · **WCAG:** 4.1.2 · **Tier:** `violation` (the ARIA spec says MUST and the markup proves the link wrong) or `likely` · **Engine:** `engine-widgets`

## What it catches

A custom widget is made of parts that point at each other with ARIA attributes: a button points at the popup it opens, a combobox at its list of suggestions, a tab at its panel. axe-core checks that the id in such an attribute exists. This rule checks what the id points at:

| Problem                                                                                                                                                                                          | Tier        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| `aria-haspopup` announces one kind of popup (`true` means a menu) and the element it controls is another kind: a menu button that opens a `listbox`.                                             | `violation` |
| A combobox controls a popup that is a dialog, grid or tree, but has no `aria-haspopup` that says so (a combobox announces a listbox by default).                                                 | `violation` |
| A combobox controls content with no popup role at all, such as a plain `<ul>` of suggestions. A combobox popup must be a listbox, tree, grid or dialog.                                          | `violation` |
| `aria-activedescendant` points at an element outside the widget: not inside it, not in an element it owns (`aria-owns`) and, for a combobox, textbox or searchbox, not in the popup it controls. | `violation` |
| `aria-activedescendant` points inside the widget, but not at one of its items: a `<span>` inside the option instead of the `role="option"` itself.                                               | `likely`    |
| `aria-controls` points at a wrapper around the popup instead of the popup itself, or `aria-haspopup` is on a button that opens ordinary content.                                                 | `likely`    |
| A tab's `aria-controls` points at something that is not a `role="tabpanel"`. Reported once per tab list.                                                                                         | `likely`    |

The engine reads the page as it loaded, and reads each combobox again with its popup open and an option active, because many comboboxes set `aria-controls` and `aria-activedescendant` only then. Missing ids, invalid values and missing required attributes are left to axe-core (`aria-valid-attr-value`, `aria-required-attr`), so nothing is reported twice. A custom element or component whose rendering can't be seen (its role may come from `ElementInternals`) is never used as proof, and an empty popup container that may be filled later is not reported.

The same check runs without a browser on a component's HTML or JSX through the `check_widget` MCP tool, so a coding agent can catch these before the code lands. There it reads only what the markup says: values computed at runtime and what child components render are skipped.

The `aria_pattern` MCP tool (and `clear-a11y explain <widget>`) lists these relationships for each widget pattern: which attribute, on which element, must point at which role, the tier when it is wrong, and a correct example. The list is built from the same role tables this check reads, and every example is run through the check in the tests, so the two can't disagree.

## Who it affects

Screen reader users. When `aria-haspopup` promises a menu and a listbox opens, the screen reader tells them to expect menu items and the keys they know for menus don't apply. When a combobox's suggestions are a plain list, they are not announced as options, so users don't hear how many there are or which one is highlighted. When `aria-activedescendant` points outside the widget, the active item is announced without its list, position or selected state, or not at all. When a tab doesn't point at its panel, users can't tell which content belongs to it.

## Tier

`violation` under WCAG [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) only where WAI-ARIA 1.2 says authors MUST and the markup proves the relationship wrong:

- [`aria-haspopup`](https://www.w3.org/TR/wai-aria-1.2/#aria-haspopup): the popup container's role must be menu, listbox, tree, grid or dialog, and the value must match it.
- [`combobox`](https://www.w3.org/TR/wai-aria-1.2/#combobox): `aria-controls` refers to the popup, the popup must be a listbox, tree, grid or dialog, and a popup other than a listbox needs a matching `aria-haspopup`.
- [`aria-activedescendant`](https://www.w3.org/TR/wai-aria-1.2/#aria-activedescendant): the target must be owned by the focused element (a descendant or `aria-owns`), or by the element a combobox, textbox or searchbox controls.

The rest is `likely`: [`tabpanel`](https://www.w3.org/TR/wai-aria-1.2/#tabpanel) only says authors SHOULD point a tab's `aria-controls` at its panel, and an active descendant that is inside the widget but not one of its items, or a wrapper around a popup, usually works in part. On a page too large to read whole, problems proven by the absence of something (no popup role, a target outside the widget) are `likely` too.

## How to fix

Point each relationship at the element with the right role:

```html
<!-- aria-haspopup matches the role of the popup it controls -->
<button type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="sort-list">
  Sort by
</button>
<ul role="listbox" id="sort-list" aria-label="Sort by" hidden>
  <li role="option" id="sort-price" aria-selected="true">Price</li>
</ul>

<!-- The combobox controls the listbox, and aria-activedescendant points at the option itself -->
<input
  role="combobox"
  aria-expanded="true"
  aria-controls="countries"
  aria-activedescendant="country-fr"
/>
<ul role="listbox" id="countries" aria-label="Countries">
  <li role="option" id="country-fr">France</li>
</ul>

<!-- Each tab controls its tabpanel -->
<button role="tab" id="tab-details" aria-selected="true" aria-controls="panel-details">
  Details
</button>
<div role="tabpanel" id="panel-details" aria-labelledby="tab-details">…</div>
```

If the popup really is a dialog (a date picker), say so with `aria-haspopup="dialog"`. If a button opens a plain list of links (a site navigation flyout), remove `aria-haspopup` and use `aria-expanded` and `aria-controls` as a disclosure. Copy-pasted templates are a common cause of `aria-activedescendant` pointing into another widget: give every widget's items their own ids.

## Examples

- Barrier: [`fixtures/site/widgets/widget-relationships.html`](../../../fixtures/site/widgets/widget-relationships.html)
- Correct pattern: [`fixtures/site/widgets/widget-relationships-ok.html`](../../../fixtures/site/widgets/widget-relationships-ok.html)
