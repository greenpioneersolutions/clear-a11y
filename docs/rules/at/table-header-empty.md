---
id: at/table-header-empty
title: Table header cell with no text
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Table header cell with no text

**Rule:** `at/table-header-empty` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

A header cell (`<th>`, or a cell with role `columnheader` or `rowheader`) with no text, when data cells sit under it (a column header) or beside it (a row header). "No text" means no visible or visually hidden text, no `aria-label` or `aria-labelledby`, no `alt` on an image inside it, no `title`, no words inserted with CSS, and no form control or link inside it. Text hidden with `aria-hidden="true"`, such as an icon, doesn't count.

Each cell is placed in the table's grid the way the HTML table model places it, so `colspan` and `rowspan` are followed. A header is a column header when its `scope` or role says so, or when it is in `<thead>` or in a row made only of header cells; otherwise it is a row header.

An empty top-left cell above a column of row headers labels no data cell, so this rule leaves it alone; [`at/table-header-corner-empty`](table-header-corner-empty.md) asks about it instead. Tables with `role="presentation"` or `role="none"` and hidden tables are left alone too. Up to 10 per page.

## Who it affects

Screen readers announce a data cell with its column or row header ("Total, £18.40"). Under an empty header, the cells are announced with no name, so people hear "Cancel order 1042" or "Yes" and have to work out what the column is from the cells around it.

## Tier

A header with no text gives its cells no header ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), technique [H51](https://www.w3.org/WAI/WCAG22/Techniques/html/H51)). A column of buttons can still be understood from the buttons' own names, so the rule is `likely`, not `violation`.

The [GDS accessibility tool audit](https://alphagov.github.io/accessibility-tool-audit/test-cases.html#tables-table-has-an-empty-table-header) counts an empty top-left `<th>` as a failure, while W3C's repaired [Before and After Demonstration](https://www.w3.org/WAI/demos/bad/after/survey.html) survey table uses one. Because it labels no data cell, that corner is a question for [`at/table-header-corner-empty`](table-header-corner-empty.md), not a `likely` here.

## Evidence

`evidence.html` is the header cell; `evidence.data` has the table's selector (`table`), whether it is a column or row header (`axis`), and how many data cells it labels (`cells`).

## How to fix

Name the column. If the design shows no text there, use visually hidden text. If the cell names nothing, make it a `<td>`:

```html
<!-- before -->
<th scope="col"></th>
<!-- after -->
<th scope="col"><span class="visually-hidden">Actions</span></th>
```

## Examples

- Barrier: [`fixtures/site/at/table-header-empty.html`](../../../fixtures/site/at/table-header-empty.html) (an empty header over buttons, and a header that is only a hidden icon)
- Correct pattern: [`fixtures/site/at/table-header-empty-ok.html`](../../../fixtures/site/at/table-header-empty-ok.html)
