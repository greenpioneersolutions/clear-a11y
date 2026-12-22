---
axe: aria-required-children
title: Role without the child roles it needs
wcag: [1.3.1]
---

# Role without the child roles it needs

**Rule:** `static/aria-required-children` · **WCAG:** 1.3.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `aria-required-children`)

## What it catches

An element with a `role` that is only a container for other roles, but whose children don't have those roles. A `role="list"` is made of `role="listitem"` elements, a `role="tablist"` of tabs, a `role="listbox"` of options. When the container holds something else, or nothing it should, screen readers can't present it as what the role promises.

The container roles axe checks, and what each one must hold:

| Role                        | Must hold                                                    |
| --------------------------- | ------------------------------------------------------------ |
| `list`                      | `listitem`                                                   |
| `listbox`                   | `option` (or `group` with options)                           |
| `menu`, `menubar`           | `menuitem`, `menuitemcheckbox`, `menuitemradio` (or `group`) |
| `tablist`                   | `tab`                                                        |
| `tree`                      | `treeitem` (or `group`)                                      |
| `table`, `grid`, `treegrid` | `row` (or `rowgroup` with rows)                              |
| `row`                       | `cell`, `gridcell`, `columnheader` or `rowheader`            |
| `rowgroup`                  | `row`                                                        |
| `feed`                      | `article`                                                    |

axe reports two kinds of problem:

- **A child that doesn't belong.** A link, button or other element with a role of its own, or anything that takes focus, sits directly in the container. The usual causes are `role="list"` on a `<div>` of links, `role="tablist"` around plain `<button>` elements, and `role="menu"` on a navigation bar of links.
- **No required child at all.** The container has text or elements, but none of them has the role it needs.

Elements without a role (a `<div>` or `<span>` used for layout) don't count either way: axe looks through them to their children, so a styling wrapper between a `role="list"` and its `role="listitem"` elements is fine. Only the `role` attribute is checked; a native `<ul>`, `<select>` or `<table>` is axe's [`list`](list.md) and other rules' business. Children joined to the container with `aria-owns` count as its children.

axe asks a person (`needs-review`) when a list, listbox, menu, menubar, tablist, tree, grid, table, treegrid or rowgroup is completely empty: it may be filled by a script later, as with search suggestions that haven't arrived yet. A container marked `aria-busy="true"` while it loads isn't reported for having no children yet.

## Who it affects

Screen reader users. A real list is announced as "list, 3 items" and a real tab list as "tab 1 of 3"; a broken one is announced as an empty or half-made widget, or its children are read as loose links and buttons with no sign that they belong together. For widgets such as listboxes, menus and tabs, the screen reader may also stop passing the arrow keys through, so the widget can't be used.

## How to fix

Give every child the role the container needs, or remove the container's role and use the native element instead. A native element is usually the better fix: `<ul>` and `<li>` need no roles at all.

```html
<!-- Before: role="list" around bare links -->
<div role="list">
  <a href="/guides/returns">Returning an item</a>
  <a href="/guides/delivery">Delivery times</a>
</div>

<!-- After, the simplest fix: a native list -->
<ul>
  <li><a href="/guides/returns">Returning an item</a></li>
  <li><a href="/guides/delivery">Delivery times</a></li>
</ul>

<!-- After, if the markup must stay as div elements: wrap each link in a list item -->
<div role="list">
  <div role="listitem"><a href="/guides/returns">Returning an item</a></div>
  <div role="listitem"><a href="/guides/delivery">Delivery times</a></div>
</div>
```

Also:

- **A row of links isn't a menu.** Site navigation is a `<nav>` with a list of links. Use `role="menu"` only for an application-style menu that follows the full keyboard pattern.
- **Tabs and listboxes need more than roles.** Give each `role="tab"` or `role="option"` the states and keyboard behavior the pattern expects (see the [ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/)); Clear A11Y's widgets layer tests those.
- **Something that must sit inside the container but isn't an item,** such as a heading or a "Load more" button, goes before or after it instead.

**React and Vue:** the same markup applies. Check the outermost element each item component renders: the role goes on it, not on an inner element.

## Correct pattern

A custom list built from `div` elements, where every child of the list has `role="listitem"`.

```html
<h2 id="related-title">Related guides</h2>
<div class="related" role="list" aria-labelledby="related-title">
  <div role="listitem"><a href="/guides/returns">Returning an item</a></div>
  <div role="listitem"><a href="/guides/delivery">Delivery times</a></div>
  <div role="listitem"><a href="/guides/sizes">Size charts</a></div>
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

A finding counts as fixed when `static/aria-required-children` no longer fires on that container.

## Examples

- Barrier: [`fixtures/site/static/list-role-link-children.html`](../../../fixtures/site/static/list-role-link-children.html) (a `role="list"` whose children are bare links)
- Correct pattern: [`fixtures/site/static/aria-required-children-ok.html`](../../../fixtures/site/static/aria-required-children-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-required-children` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-required-children)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C ACT rule bc4a75: ARIA required owned elements](https://www.w3.org/WAI/standards-guidelines/act/rules/bc4a75/)
