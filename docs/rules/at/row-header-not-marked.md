---
id: at/row-header-not-marked
title: Row header column made of data cells
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Row header column made of data cells

**Rule:** `at/row-header-not-marked` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A data table whose first column names each row, but is made of `<td>` cells instead of `<th scope="row">`. The first column counts as row names when, in the body rows:

- every first cell is bold, and fewer than half of the other cells are; or
- every first cell has the same background color, and no other cell in those rows has it.

Only rows with three or more cells count, and at least two must be left after skipping:

- rows in `<thead>` or `<tfoot>`, and rows made only of header cells;
- the first row of a table with no header cells at all (it is usually the table's own unmarked header row, which [`at/table-header-not-marked`](table-header-not-marked.md) reports);
- rows whose cells all look alike (all bold, or all on one color): header rows, total rows and striped rows say nothing about the first column.

Every first cell must have text, up to 60 characters. Tables with `role="presentation"` or `role="none"`, tables that contain other tables (layout) and hidden tables are left alone. Up to 10 per page.

A two-column table (a label and its value on each row) is left alone: reading the row from left to right already gives the label, and row headers matter most when a row holds several values.

## Who it affects

Screen readers let people move down a column and announce the row header with each cell ("Child, £2.60"). Without `<th scope="row">`, moving down the "Peak" column gives "£5.20", "£2.60", "£14.00", and people have to go back to the start of each row to find out which ticket it is.

## Tier

A first column styled apart from the rest is a strong sign of row headers ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), technique [H63](https://www.w3.org/WAI/WCAG22/Techniques/html/H63), failure [F91](https://www.w3.org/WAI/WCAG22/Techniques/failures/F91)), but a bold or shaded column can occasionally be data that is only emphasized, so the rule is `likely`, not `violation`.

axe-core's `td-has-header` passes these tables, because each data cell already has a column header.

## Evidence

`evidence.html` is the table; `evidence.data.reason` is `bold` or `background`, and `evidence.data.rowHeaders` lists up to five first-column texts.

## How to fix

Make the first cell of each row a `<th scope="row">`, and keep the styling on it:

```html
<!-- before -->
<tr>
  <td class="name">Adult</td>
  <td>£5.20</td>
  <td>£4.10</td>
</tr>
<!-- after -->
<tr>
  <th scope="row">Adult</th>
  <td>£5.20</td>
  <td>£4.10</td>
</tr>
```

## Examples

- Barrier: [`fixtures/site/at/row-header-not-marked.html`](../../../fixtures/site/at/row-header-not-marked.html) (a bold first column and a shaded one)
- Correct pattern: [`fixtures/site/at/row-header-not-marked-ok.html`](../../../fixtures/site/at/row-header-not-marked-ok.html)
