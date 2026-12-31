---
id: at/table-header-corner-empty
title: Empty header cell in the top-left corner of a table
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Empty header cell in the top-left corner of a table

**Rule:** `at/table-header-corner-empty` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A table with both column headers and row headers whose top-left cell is a header cell (`<th>`, or a cell with role `columnheader` or `rowheader`) with no text: no visible or visually hidden text, no `aria-label` or `aria-labelledby`, no `alt` on an image inside it, no `title`, no words inserted with CSS, and no form control or link inside it.

```html
<table>
  <caption>
    Swimming classes
  </caption>
  <tr>
    <th></th>
    <th scope="col">Morning</th>
    <th scope="col">Evening</th>
  </tr>
  <tr>
    <th scope="row">Monday</th>
    <td>Beginners</td>
    <td>Improvers</td>
  </tr>
</table>
```

The cell is found by its place in the table's grid, so a corner cell that spans rows or columns counts. It is left alone when it is a `<td>`, when it has text or a control, when it is hidden with `aria-hidden="true"`, or when data cells sit under it or beside it (then it names a real column or row, and [`at/table-header-empty`](table-header-empty.md) reports it as `likely`). Tables with `role="presentation"` or `role="none"` and hidden tables are left alone too. One per table, up to 10 per page.

## Who it affects

Screen reader users. A corner header labels the row headers below it, so some screen readers announce a blank header, or "blank", as they move down the first column, and the table reads as if it has a header with no name. Others say nothing for it.

## Tier

This is a question, not a failure, because people who know accessibility disagree about it. The [GDS accessibility tool audit](https://alphagov.github.io/accessibility-tool-audit/test-cases.html#tables-table-has-an-empty-table-header) counts an empty top-left `<th>` as a failure. W3C's repaired [Before and After Demonstration survey page](https://www.w3.org/WAI/demos/bad/after/survey.html) uses one in a page W3C counts as passing, while the W3C [tables tutorial](https://www.w3.org/WAI/tutorials/tables/two-headers/) puts a `<td>` in the corner. axe-core's `empty-table-header` rule is a best practice with no WCAG tag. [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) asks that the table's structure be available to assistive technology; an empty header adds a header that names nothing. Because the answer depends on the table and on how much a blank announcement matters, the rule asks, and it is never `violation`.

The finding's `question` is the yes/no a reviewer answers: whether the corner should be a data cell (`<td>`) or a header with text.

## Evidence

`evidence.html` is the corner cell; `evidence.data` has the table's selector (`table`) and whether the cell reads as a column or row header (`axis`).

## How to fix

If the corner names nothing, make it a `<td>`. If it does name something (what the row headers are, such as "Day" or "Name"), give it that text, visually hidden if the design shows none:

```html
<!-- before -->
<tr>
  <th></th>
  <th scope="col">Morning</th>
  <th scope="col">Evening</th>
</tr>
<!-- after: a data cell -->
<tr>
  <td></td>
  <th scope="col">Morning</th>
  <th scope="col">Evening</th>
</tr>
<!-- or: a header with a name -->
<tr>
  <th scope="col"><span class="visually-hidden">Day</span></th>
  <th scope="col">Morning</th>
  <th scope="col">Evening</th>
</tr>
```

## Examples

- Barrier: [`fixtures/site/at/table-header-corner-empty.html`](../../../fixtures/site/at/table-header-corner-empty.html) (a timetable with an empty `<th>` in the corner)
- Correct pattern: [`fixtures/site/at/table-header-corner-empty-ok.html`](../../../fixtures/site/at/table-header-corner-empty-ok.html) (a `<td>` corner, and a corner header with visually hidden text)
