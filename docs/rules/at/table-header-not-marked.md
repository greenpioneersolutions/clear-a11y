---
id: at/table-header-not-marked
title: Table header row made of data cells
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Table header row made of data cells

**Rule:** `at/table-header-not-marked` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A data table with no header cells at all (no `<th>`, no `<td scope>`, no cell with role `columnheader` or `rowheader`) whose first row is clearly a header row:

- it is inside `<thead>`; or
- every cell in it is bold, and fewer than half of the cells below are; or
- every cell in it has the same background color, no cell below has that color, and there are at least two rows below (so striped rows aren't mistaken for a header).

The first row needs at least two cells with short text (up to 60 characters; a blank top-left corner is fine) and at least one row under it. Tables with `role="presentation"` or `role="none"`, tables that contain other tables (layout), and hidden tables are left alone. Up to 10 per page.

A first column of row names made of `<td>` cells is reported by [`at/row-header-not-marked`](row-header-not-marked.md), and empty header cells by [`at/table-header-empty`](table-header-empty.md).

## Who it affects

Screen readers announce a data cell together with its column header ("Price, £3.95"), and let people move along a row or down a column hearing the headers change. Without `<th>`, a table of prices becomes a list of unlabelled numbers, and people have to remember the first row to make sense of every cell after it.

## Tier

A header row in `<thead>` or styled apart from the rest is a strong sign ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), technique [H51](https://www.w3.org/WAI/WCAG22/Techniques/html/H51), failure [F91](https://www.w3.org/WAI/WCAG22/Techniques/failures/F91)), but a styled first row can occasionally be data (a highlighted total), so the rule is `likely`, not `violation`.

axe-core's table rules (`th-has-data-cells`, `td-has-header`) need at least one `<th>`, or decide that a table with none is a layout table, so they don't report this pattern.

## Evidence

`evidence.html` is the table; `evidence.data.reason` is `thead`, `bold` or `background`, and `evidence.data.headers` lists the first row's text.

## How to fix

Make the header cells `<th>` with a `scope`, and name the table with a `<caption>`:

```html
<!-- before -->
<table>
  <tr class="head">
    <td>Ticket</td>
    <td>Peak</td>
    <td>Off-peak</td>
  </tr>
  <tr>
    <td>Adult</td>
    <td>£5.20</td>
    <td>£4.10</td>
  </tr>
</table>
<!-- after -->
<table>
  <caption>
    Swimming prices
  </caption>
  <tr>
    <th scope="col">Ticket</th>
    <th scope="col">Peak</th>
    <th scope="col">Off-peak</th>
  </tr>
  <tr>
    <th scope="row">Adult</th>
    <td>£5.20</td>
    <td>£4.10</td>
  </tr>
</table>
```

## Examples

- Barrier: [`fixtures/site/at/table-header-not-marked.html`](../../../fixtures/site/at/table-header-not-marked.html), and [`fixtures/site/wcag/1-3-1-info-relationships.html`](../../../fixtures/site/wcag/1-3-1-info-relationships.html) (bold first row)
- Correct pattern: [`fixtures/site/at/table-header-not-marked-ok.html`](../../../fixtures/site/at/table-header-not-marked-ok.html)
