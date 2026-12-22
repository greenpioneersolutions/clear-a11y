---
axe: aria-required-parent
title: Role outside the parent role it needs
wcag: [1.3.1]
---

# Role outside the parent role it needs

**Rule:** `static/aria-required-parent` · **WCAG:** 1.3.1 · **Tier:** `violation` (axe is always sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-required-parent`)

## What it catches

An element with a `role` that only makes sense inside a particular container, placed where that container isn't. A `role="listitem"` is an item of a list, a `role="tab"` is one tab of a tab list, a `role="option"` is one choice in a listbox. Without the container around it, the item belongs to nothing.

The roles axe checks, and the container each one needs:

| Role                                            | Must be inside                            |
| ----------------------------------------------- | ----------------------------------------- |
| `listitem`                                      | `list`                                    |
| `option`                                        | `listbox` (a `group` in between is fine)  |
| `menuitem`, `menuitemcheckbox`, `menuitemradio` | `menu` or `menubar` (or a `group` in one) |
| `tab`                                           | `tablist`                                 |
| `treeitem`                                      | `tree` (or a `group` in one)              |
| `row`                                           | `table`, `grid`, `treegrid` or `rowgroup` |
| `cell`, `gridcell`, `columnheader`, `rowheader` | `row`                                     |

Elements without a role in between, such as layout `<div>` elements, don't matter: axe looks past them to the nearest ancestor that has a role. A container that claims the item with `aria-owns` counts as its parent. Only the `role` attribute is checked; an `<li>` outside a list is axe's `listitem` rule.

The usual causes are a card grid or carousel whose items keep `role="listitem"` after the container's `role="list"` was removed in a redesign, `role="tab"` buttons whose wrapper has no `role="tablist"`, `role="option"` items rendered into a popup that isn't the `role="listbox"` element, and a component library item used outside its matching container.

## Who it affects

Screen reader users. Items in a real list or tab list are announced with their position ("2 of 5"), and the user can jump past the whole group. An item with no container is announced as a stray list item, tab or option with no count and no group, or its role is ignored. For tabs, options and menu items, the screen reader may not treat the group as one widget, so arrow-key navigation doesn't work as expected.

## How to fix

Put the container role on the element that holds the items, or remove the item roles if the items aren't a group. Using native elements avoids the problem: an `<li>` inside a `<ul>` needs no roles.

```html
<!-- Before: list items with no list around them -->
<div class="cards">
  <div class="card" role="listitem"><a href="/guides/returns">Returning an item</a></div>
  <div class="card" role="listitem"><a href="/guides/delivery">Delivery times</a></div>
</div>

<!-- After: the container is the list -->
<div class="cards" role="list">
  <div class="card" role="listitem"><a href="/guides/returns">Returning an item</a></div>
  <div class="card" role="listitem"><a href="/guides/delivery">Delivery times</a></div>
</div>
```

Also:

- **Check the element the container role is on.** It must be an ancestor of the items. A `role="listbox"` on a wrapper next to the options, rather than around them, doesn't count; neither does a container in another part of the page unless it lists the items in `aria-owns`.
- **Don't put a different role in between.** Wrappers with no role, or with `role="presentation"`, are fine. A `role="region"`, or a `role="group"` where the table above doesn't allow one, between a tab list and its tabs breaks the link.
- **Widgets need more than roles.** Tabs, options and menu items also need their states and keyboard behavior ([ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/)); Clear A11Y's widgets layer tests those.

**React and Vue:** the same markup applies. When a component renders the items through a portal or teleport (common for dropdowns), render the `role="listbox"` element in the same place, around them.

## Correct pattern

Guide cards that keep their `role="listitem"`, inside a container with `role="list"`. The layout `div` between them has no role, so it doesn't break the link.

```html
<h2 id="guides-title">Popular guides</h2>
<div role="list" aria-labelledby="guides-title">
  <div class="cards">
    <div class="card" role="listitem"><a href="/guides/returns">Returning an item</a></div>
    <div class="card" role="listitem"><a href="/guides/delivery">Delivery times</a></div>
    <div class="card" role="listitem"><a href="/guides/sizes">Size charts</a></div>
  </div>
</div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/help --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-required-parent` no longer fires on that element.

## Examples

- Barrier: [`fixtures/site/static/listitem-role-no-list.html`](../../../fixtures/site/static/listitem-role-no-list.html) (guide cards with `role="listitem"` in a container with no `role="list"`)
- Correct pattern: [`fixtures/site/static/aria-required-parent-ok.html`](../../../fixtures/site/static/aria-required-parent-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-required-parent` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-required-parent)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C ACT rule ff89c9: ARIA required context role](https://www.w3.org/WAI/standards-guidelines/act/rules/ff89c9/)
