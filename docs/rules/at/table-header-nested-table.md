---
id: at/table-header-nested-table
title: Table inside a table header cell
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Table inside a table header cell

**Rule:** `at/table-header-nested-table` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A header cell (`<th>`, or a cell with role `columnheader` or `rowheader`) that holds a visible table (`<table>`, or an element with role `table`, `grid` or `treegrid`). A table inside a data cell (`<td>`) is left alone: that is advisory, not a failure on its own. Tables with `role="presentation"` or `role="none"` and hidden tables are left alone. Up to 10 per page.

## Who it affects

A header's text is announced with every cell it labels. When the header holds a table, screen readers either read the whole inner table again with each of those cells or cut the header short, and the inner table's rows and columns have no place in the outer table's grid. People lose track of which total belongs to which item.

## Tier

Header cells should hold a short name for their row or column ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), technique [H51](https://www.w3.org/WAI/WCAG22/Techniques/html/H51)). How badly a nested table reads differs between screen readers, so the rule is `likely`, not `violation`.

## Evidence

`evidence.html` is the header cell; `evidence.data` has the outer table's selector (`table`) and the number of tables inside the cell (`nestedTables`).

## How to fix

Keep the header to a short name, and move the inner table out: give its rows their own row headers in the outer table, or put it after the outer table with its own caption.

```html
<!-- before -->
<tr>
  <th scope="row">
    Holiday
    <table>
      …
    </table>
  </th>
  <td>£609.98</td>
</tr>
<!-- after -->
<tr>
  <th scope="row">Holiday</th>
  <td>£609.98</td>
</tr>
<!-- and after the table -->
<table>
  <caption>
    Holiday costs
  </caption>
  …
</table>
```

## Examples

- Barrier: [`fixtures/site/at/table-header-nested-table.html`](../../../fixtures/site/at/table-header-nested-table.html)
- Correct pattern: [`fixtures/site/at/table-header-nested-table-ok.html`](../../../fixtures/site/at/table-header-nested-table-ok.html)
