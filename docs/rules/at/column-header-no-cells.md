---
id: at/column-header-no-cells
title: Column header with no cells under it
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Column header with no cells under it

**Rule:** `at/column-header-no-cells` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

In a table or grid built from ARIA roles (`role="table"`, `grid` or `treegrid` on an element other than `<table>`), a `columnheader` with no cell under it in any row below: the rows have fewer cells than the header row. Cells are placed by `aria-colindex` when the page sets it, and `aria-colspan` and `aria-rowspan` are followed. A row header under a column header counts as a cell for it. A table with no data cells at all (still loading, or empty) is left alone. Up to 10 per page.

HTML `<table>` elements are left to axe-core's `th-has-data-cells`, which checks the same thing for `<th>`.

## Who it affects

Screen readers pair each cell with the column header above it. When a row is short, a column header labels nothing, and if the missing cell was left out of the middle of the row, the cells after it are announced under the wrong header.

## Tier

This is ACT rule [d0f69e, "Table header cell has assigned cells"](https://www.w3.org/WAI/standards-guidelines/act/rules/d0f69e/proposed/), mapped to [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html). Sparse grids that render only some columns are hard to tell apart from short rows when they don't set `aria-colindex`, so the rule is `likely`, not `violation`.

## Evidence

`evidence.html` is the column header; `evidence.data` has the table's selector (`table`) and the header's column number, counting from 1 (`column`).

## How to fix

Give every row a cell for every column, even an empty one. For a cell that spans columns, set `aria-colspan`. Remove a column header that has no column.

```html
<!-- before -->
<div role="row">
  <span role="cell">1A</span>
  <span role="cell">A. Okafor</span>
</div>
<!-- after -->
<div role="row">
  <span role="cell">1A</span>
  <span role="cell">A. Okafor</span>
  <span role="cell">Friday</span>
</div>
```

## Examples

- Barrier: [`fixtures/site/at/column-header-no-cells.html`](../../../fixtures/site/at/column-header-no-cells.html)
- Correct pattern: [`fixtures/site/at/column-header-no-cells-ok.html`](../../../fixtures/site/at/column-header-no-cells-ok.html)
