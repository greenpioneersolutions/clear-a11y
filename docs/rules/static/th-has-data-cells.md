---
axe: th-has-data-cells
title: Table header with no data cells
wcag: [1.3.1]
---

# Table header with no data cells

**Rule:** `static/th-has-data-cells` · **WCAG:** 1.3.1 · **Tier:** always `needs-review` (axe can't tell whether the table is broken or just has an empty column; the static engine settles tables with no data at all) · **Engine:** `engine-static` (axe-core rule `th-has-data-cells`)

## What it catches

A data table with a header cell that has no data cell to describe. Each `<th>` (or element with `role="columnheader"` or `role="rowheader"`) in an HTML `<table>` should head something: the cells under a column header, or the cells to the right of a row header. axe reports the table when a header with text has no such cell.

The usual causes are:

- **Rows shorter than the header row.** The header row has four cells and the rows below have three, often because a column was dropped from the data but not from the header.
- **A layout table with `<th>` cells** used for styling, where nothing is tabular.
- **A table that has been emptied,** such as a list of orders with no orders yet.

A header that a data cell names in its `headers` attribute counts as having a cell, and so does one a cell points at with `aria-labelledby`. Empty headers, and tables axe treats as layout tables, aren't checked.

axe always asks a person (`needs-review`) about this rule: a column can be empty on purpose, and axe can't tell that from a mistake. The static engine answers one case itself. When a table has header cells and no data cell anywhere, such as an orders table before there are any orders, no data can lose its header, so the question is dropped. A table with any data cell keeps it.

Tables built from ARIA roles (`role="table"` or `role="grid"`) aren't checked by this rule. Clear A11Y's [`at/column-header-no-cells`](../at/column-header-no-cells.md) checks those.

## Who it affects

Screen reader users. When they move through a table, the screen reader reads each cell with its header ("Pool, Main"). A header with no cells, or cells that drifted under the wrong header because a row is short, gives them wrong or missing context, and they can't tell which value belongs to which heading.

## How to fix

Make every header head something: give each row a cell for every column, and remove headers that have no column.

```html
<!-- Before: four headers, three cells per row -->
<table>
  <tr>
    <th>Day</th>
    <th>Class</th>
    <th>Pool</th>
    <th>Notes</th>
  </tr>
  <tr>
    <td>Mon</td>
    <td>Beginners</td>
    <td>Main</td>
  </tr>
</table>

<!-- After: every row has a cell for Notes, even an empty one -->
<table>
  <tr>
    <th>Day</th>
    <th>Class</th>
    <th>Pool</th>
    <th>Notes</th>
  </tr>
  <tr>
    <td>Mon</td>
    <td>Beginners</td>
    <td>Main</td>
    <td></td>
  </tr>
</table>
```

Also:

- **A cell that covers several columns** needs `colspan`, so the columns after it still line up with their headers.
- **A layout table** shouldn't use `<th>` at all; better still, lay the content out with CSS grid or flexbox.
- **An empty table** can show a message such as "No orders yet" in a paragraph next to it, or in a row whose single cell spans every column.

**React and Vue:** when rows come from data, render a cell for every column in every row, even when the value is missing. A row component that skips `null` values is a common cause.

## Correct pattern

A timetable with column headers along the top and the day as a row header. Every header has cells under it or to its right.

```html
<table>
  <caption>
    Lessons this week
  </caption>
  <thead>
    <tr>
      <th scope="col">Day</th>
      <th scope="col">Class</th>
      <th scope="col">Pool</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th scope="row">Mon</th>
      <td>Beginners</td>
      <td>Main</td>
    </tr>
    <tr>
      <th scope="row">Wed</th>
      <td>Improvers</td>
      <td>Small</td>
    </tr>
  </tbody>
</table>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/timetable --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/th-has-data-cells` no longer fires on that table. If a column is empty on purpose, answer the finding's yes/no question instead.

## Examples

- Barrier: [`fixtures/site/static/th-no-data-cells.html`](../../../fixtures/site/static/th-no-data-cells.html) (a Notes column header with no cells under it)
- Correct pattern: [`fixtures/site/static/th-has-data-cells-ok.html`](../../../fixtures/site/static/th-has-data-cells-ok.html) (the code above)
- Also no finding: [`fixtures/site/static/th-has-data-cells-header-only-ok.html`](../../../fixtures/site/static/th-has-data-cells-header-only-ok.html) (an orders table with header rows and no orders yet; the engine settles axe's question)

## Further reading

- [axe-core rule `th-has-data-cells` on Deque University](https://dequeuniversity.com/rules/axe/4.14/th-has-data-cells)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C ACT rule d0f69e: Table header cell has assigned cells](https://www.w3.org/WAI/standards-guidelines/act/rules/d0f69e/)
