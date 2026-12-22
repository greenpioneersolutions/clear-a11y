---
id: at/layout-table-reading-order
title: Layout table that doesn't make sense read row by row
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Layout table that doesn't make sense read row by row

**Rule:** `at/layout-table-reading-order` · **WCAG:** 1.3.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A table used for layout whose content only makes sense read down its columns ([F49](https://www.w3.org/WAI/WCAG22/Techniques/failures/F49)). The rule looks at HTML tables with `role="presentation"` (or `none`), and at tables with no header cells, no `scope`, no caption and no summary. It places the cells on the table grid (with `rowspan` and `colspan`), reads the cells that have text row by row, as screen readers do, and reports the table when:

- **a sentence is cut off:** a cell of three or more words stops mid-sentence (it ends in a letter, a digit, a comma or a hyphen), its text goes on in the next cell below it (which starts with a lowercase letter), and another cell is read in between;
- **a sentence ending in a colon is cut off from what it introduces:** a cell of six or more words ends in a colon ("you can only book by calling the box office:"), the next cell read is the one beside it, and the row below spans under both cells. What the colon introduces is below, and the cell beside it is read in between. This is the pattern on the W3C Before and After Demonstration (BAD) tickets page;
- **a field is read before the text that names it:** a cell holds a text field, select or text area with no accessible name (no `<label>`, `aria-label`, `aria-labelledby`, `title` or `placeholder`), the short text under it in the row below (up to four words, not a sentence) is all that says what it is for, and the cell beside it is read in between. A cell whose own text ends in a colon ("Email:") labels its field, and short text above the field is its label, so neither is reported. This is the pattern on the BAD survey page, where two e-mail fields are read before "eMail Address" and "Retype eMail"; or
- **numbered steps run down the columns:** three or more cells numbered `1.`, `Step 2` and so on are in sequence down the columns and out of sequence across the rows (1, 4, 2, 5, 3, 6).

Tables with header cells are data tables and are left to the table rules. Text cut short where the page read stops (400 characters a cell) is never taken as ending in a colon. At most 40 rows of 20 cells are read per table, and at most 10 tables are reported per page.

## Who it affects

Screen readers read a table one row at a time, left to right. When a layout table places a story or a list of steps down a column, blind users hear it interrupted by whatever sits in the next column: half a sentence, then a heading from the sidebar, then the rest of the sentence, or step 1, then step 4. When it puts a field's text in the row below, they reach the field before they learn what to type in it.

## Tier

`needs-review`: [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) lists F49 as a failure, but whether a layout table makes sense when linearized is a judgment. The rule only finds strong signs of a break, and asks a person to read the cells in row order. The linear reading is in the evidence.

## Evidence

`evidence.html` is the table; `evidence.data` has `kind` (`sentence`, `lead-in`, `field` or `steps`), `linearReading` (the cells with text in the order a screen reader reads them; for `field`, cells with an unnamed field too, each field shown as `[text field]`) and, for steps, `columnOrder` (the numbered cells read down the columns). For `lead-in` and `field`, `from` is the cell the content starts in, `between` the cell read next and `to` the cell below it (for `field`, the text that names the field). `itemBoxes` holds each cell's box (`x`, `y`, `width`, `height` in page CSS px), item for item with `linearReading`. When screenshots are on, `evidence.screenshot` is a crop around the cells and `screenshotClip` says which part of the page it shows.

The HTML report shows the cells "Row by row" as a numbered list and, for steps, "Down the columns" next to it, each cell tagged with where it sits in the other order. The screenshot crop above the lists numbers each cell in the order a screen reader reads it, row by row. The report's **Reading order** view lists these findings.

## How to fix

Lay the page out with CSS, with the content in the DOM in reading order:

```html
<!-- before: steps run down the columns of a layout table -->
<table role="presentation">
  <tr>
    <td>1. Fill the urn</td>
    <td>3. Put the tea in the pot</td>
  </tr>
  <tr>
    <td>2. Switch it on</td>
    <td>4. Pour on the water</td>
  </tr>
</table>
<!-- after: a list in CSS columns, which keep the DOM order -->
<ol style="columns: 2">
  <li>Fill the urn</li>
  <li>Switch it on</li>
  <li>Put the tea in the pot</li>
  <li>Pour on the water</li>
</ol>
```

If the table must stay, arrange its cells so that reading them row by row gives the right order: keep each sentence or step in one cell, put what a colon introduces in the same cell, and put the cells in reading order across the rows. Give each field a `<label>` in its own cell, above or before it:

```html
<!-- before: the text under each field is read after both fields -->
<tr>
  <td><input id="adults" /></td>
  <td><input id="children" /></td>
</tr>
<tr>
  <td>Adults</td>
  <td>Children</td>
</tr>
<!-- after: each label is in the field's cell, before it, and linked to it -->
<tr>
  <td><label for="adults">Adults</label> <input id="adults" /></td>
  <td><label for="children">Children</label> <input id="children" /></td>
</tr>
```

## Examples

- Barrier: [`fixtures/site/at/layout-table-reading-order.html`](../../../fixtures/site/at/layout-table-reading-order.html)
- Correct pattern: [`fixtures/site/at/layout-table-reading-order-ok.html`](../../../fixtures/site/at/layout-table-reading-order-ok.html)
- Barrier (a colon and a field cut off from the row below): [`fixtures/site/at/layout-table-reading-order-split.html`](../../../fixtures/site/at/layout-table-reading-order-split.html)
- Correct pattern: [`fixtures/site/at/layout-table-reading-order-split-ok.html`](../../../fixtures/site/at/layout-table-reading-order-split-ok.html)
