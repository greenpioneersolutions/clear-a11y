---
axe: td-headers-attr
title: Table cell headers that point at the wrong cells
wcag: [1.3.1]
---

# Table cell headers that point at the wrong cells

**Rule:** `static/td-headers-attr` · **WCAG:** 1.3.1 · **Tier:** `violation`, or `needs-review` when the only problem is a `headers` attribute left empty · **Engine:** `engine-static` (axe-core rule `td-headers-attr`)

## What it catches

A table cell whose `headers` attribute doesn't lead to a header of the same table. The `headers` attribute lists the `id`s of the header cells that describe a cell, and screen readers read those headers out with it. axe reports the table when a cell's `headers` names:

- an `id` that no cell of the same table has, for example because the header's `id` was renamed, or the header is in another table;
- a cell that isn't a header, such as a `<td>`;
- the cell itself.

The usual causes are tables generated from a template where the header `id`s changed but the cells' `headers` values didn't, `id`s made unique per page (`col-price-2`) on one side only, and tables copied from one page to another, keeping `headers` values that point at the old table.

A cell with `headers=""` (empty) is a weaker case: it describes no header, and axe can't tell whether that was meant. When nothing else in the table is wrong, axe asks a person (`needs-review`).

Cells hidden from screen readers aren't checked, and neither are tables with `role="presentation"` or `role="none"`. Only `<table>` elements are checked: tables built from ARIA roles have no `headers` attribute to check.

## Who it affects

Screen reader users. As they move through a table, the screen reader reads each cell with its headers ("Saturday, Opens, 08:00"). When `headers` is set, it replaces the headers the screen reader would work out from the table's layout, so a `headers` value that points at nothing leaves the cell with no header at all, and one that points at the wrong cell reads out the wrong one.

## How to fix

Make every `id` in a `headers` attribute the `id` of a `<th>` in the same table. When you rename a header's `id`, rename it in the cells too.

```html
<!-- Before: the headers were renamed, the cells still point at "open" and "close" -->
<tr>
  <th id="day">Day</th>
  <th id="opens">Opens</th>
  <th id="closes">Closes</th>
</tr>
<tr>
  <th id="sat" headers="day">Saturday</th>
  <td headers="sat open">08:00</td>
  <td headers="sat close">18:00</td>
</tr>

<!-- After: every id in headers belongs to a header cell of this table -->
<tr>
  <th id="day">Day</th>
  <th id="opens">Opens</th>
  <th id="closes">Closes</th>
</tr>
<tr>
  <th id="sat" headers="day">Saturday</th>
  <td headers="sat opens">08:00</td>
  <td headers="sat closes">18:00</td>
</tr>
```

Also:

- **A simple table doesn't need `headers` at all.** With one row of column headers and, at most, one column of row headers, `<th scope="col">` and `<th scope="row">` are enough, and there are no `id`s to keep in step.
- **Use `headers` for complex tables**, where a cell sits under two levels of headers or a header covers only part of a column.
- **Generate both sides from one value.** When a template builds the table, make the header's `id` and the cells' `headers` from the same variable, so they can't drift apart.

**React and Vue:** the attribute is `headers` in both. Build the `id`s from the column key (`` `${tableId}-${column.key}` ``) in one helper that the header row and the body rows both call.

## Correct pattern

Opening hours, where each time cell names its day and its column with `headers`.

```html
<table>
  <caption>
    Pool opening hours
  </caption>
  <tr>
    <th id="day">Day</th>
    <th id="opens">Opens</th>
    <th id="closes">Closes</th>
  </tr>
  <tr>
    <th id="sat" headers="day">Saturday</th>
    <td headers="sat opens">08:00</td>
    <td headers="sat closes">18:00</td>
  </tr>
  <tr>
    <th id="sun" headers="day">Sunday</th>
    <td headers="sun opens">09:00</td>
    <td headers="sun closes">16:00</td>
  </tr>
</table>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/opening-hours --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/td-headers-attr` no longer fires on that table. If an empty `headers` attribute is there on purpose, answer the finding's yes/no question instead.

## Examples

- Barrier: [`fixtures/site/static/td-headers-missing-id.html`](../../../fixtures/site/static/td-headers-missing-id.html) (time cells whose `headers` point at header `id`s that were renamed)
- Correct pattern: [`fixtures/site/static/td-headers-attr-ok.html`](../../../fixtures/site/static/td-headers-attr-ok.html) (the code above)

## Further reading

- [axe-core rule `td-headers-attr` on Deque University](https://dequeuniversity.com/rules/axe/4.14/td-headers-attr)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [W3C ACT rule a25f45: Headers attribute specified on a cell refers to cells in the same table element](https://www.w3.org/WAI/standards-guidelines/act/rules/a25f45/)
- [W3C technique H43: Using id and headers attributes to associate data cells with header cells](https://www.w3.org/WAI/WCAG22/Techniques/html/H43)
