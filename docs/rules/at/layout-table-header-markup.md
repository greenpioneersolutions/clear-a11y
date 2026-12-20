---
id: at/layout-table-header-markup
title: Layout table with data table markup
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Layout table with data table markup

**Rule:** `at/layout-table-header-markup` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

An HTML table that lays out the page but carries data table markup: a `<th>`, a `<caption>` with text, or a non-empty `summary` attribute. The table counts as layout when:

- it has `role="presentation"` or `role="none"`; or
- it has a single cell; or
- none of its header cells labels data, and at least two of these signs agree: every `<th>` is the only cell with content in its row (a title, not a header), the table holds form fields, spacer images (10 px or smaller in one direction, no alt text), another table, or headings, lists or several paragraphs.

A header cell labels data when it shares its row with another cell that has text or a control (a row of column headers, or a row header beside its value) and a data cell it labels has text or a control. Such a table is a data table and is left alone, whatever else is in it. Hidden tables are left alone. Up to 10 per page.

## Who it affects

Screen readers treat a table with `<th>`, `<caption>` or `summary` as a data table. They announce its size, rows and columns, and read the "header" again with each cell it seems to label, for content that has no rows or columns. The page becomes noisier and harder to follow, and the title in the `<th>` isn't a heading people can jump to.

## Tier

This is failure [F46](https://www.w3.org/WAI/WCAG22/Techniques/failures/F46) of [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html). Whether a table is used for layout is a judgment the signs above only suggest, so each finding is a `needs-review` question: "Is this table only used to lay out the page?"

## Evidence

`evidence.html` is the table. `evidence.data.reason` is `presentation`, `single-cell` or `layout-signals`; `evidence.data.markup` lists what it carries (`<th>`, `<caption>`, `summary`); `evidence.data.signals` lists the layout signs found.

## How to fix

Lay the content out with CSS grid or flexbox, and use a real heading for its title. If the table must stay, give it `role="presentation"` and remove the data table markup:

```html
<!-- before -->
<table>
  <tr>
    <th colspan="2">Get our newsletter</th>
  </tr>
  <tr>
    <td><label for="email">Email address</label></td>
    <td><input type="email" id="email" /></td>
  </tr>
</table>
<!-- after -->
<h2>Get our newsletter</h2>
<div class="signup">
  <label for="email">Email address</label>
  <input type="email" id="email" />
</div>
```

## Examples

- Barrier: [`fixtures/site/at/layout-table-header-markup.html`](../../../fixtures/site/at/layout-table-header-markup.html) (a `<th>` title over a form with a spacer image, a one-cell banner, and a presentation table with a caption)
- Correct pattern: [`fixtures/site/at/layout-table-header-markup-ok.html`](../../../fixtures/site/at/layout-table-header-markup-ok.html)
