---
id: at/whitespace-layout
title: Columns or a table made with spaces
engine: engine-at
wcag: [1.3.1, 1.3.2]
tier: needs-review
---

# Columns or a table made with spaces

**Rule:** `at/whitespace-layout` · **WCAG:** 1.3.1, 1.3.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Plain text lined up into a table ([F34](https://www.w3.org/WAI/WCAG22/Techniques/failures/F34)) or into side-by-side columns ([F33](https://www.w3.org/WAI/WCAG22/Techniques/failures/F33)) with runs of spaces or tabs. The rule reads text that keeps its spaces on screen (a `<pre>` block, or `white-space: pre`, `pre-wrap` or `break-spaces`) and text spaced with two or more no-break spaces in a row. It splits each line into cells at gaps of two or more spaces (or a tab), and reports a block where:

- three or more lines in a row each have two or more cells with words or numbers in them, and
- a cell starts at the same character position (give or take one) on at least three of those lines and on at least 60% of them.

Cells averaging more than 25 characters are reported as columns of text (F33); shorter cells as a table (F34). Code is left alone: `<pre>` blocks holding `<code>`, `<samp>` or `<kbd>`, code blocks from syntax highlighters, and text in `<code>`. So are drawings with a text alternative (`role="img"`, or an `aria-label` on the block). At most 60 lines of each block are read, and at most 10 blocks are reported per page.

## Who it affects

Sighted users read down each column. A screen reader reads each line straight across, so the cells of different columns run together ("Monday 9am 5pm" with nothing to say which time is the opening time), and two columns of prose are read a line of one, then a line of the other. Text reflowed on a small screen or with larger text breaks the alignment for everyone.

## Tier

`needs-review`: [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) and [Understanding 1.3.2](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) list F33 and F34 as failures, but lined-up text can also be poetry, a diagram or text whose layout doesn't carry meaning. The finding asks whether the text is a table, or columns meant to be read one at a time.

## Evidence

`evidence.html` is the block; `evidence.data` has `kind` (`table` or `columns`), the aligned `lines`, the `columns` (character positions where a column starts) and the first rows of `cells`.

## How to fix

Mark a table up as a table, and lay out columns of text with CSS:

```html
<!-- before -->
<pre>
Day         Opens   Closes
Monday      9am     5pm
</pre>
<!-- after -->
<table>
  <tr>
    <th scope="col">Day</th>
    <th scope="col">Opens</th>
    <th scope="col">Closes</th>
  </tr>
  <tr>
    <td>Monday</td>
    <td>9am</td>
    <td>5pm</td>
  </tr>
</table>
```

For columns of prose, write each column as its own block in reading order and place them with CSS `columns`, grid or flexbox.

## Examples

- Barrier: [`fixtures/site/at/whitespace-layout.html`](../../../fixtures/site/at/whitespace-layout.html)
- Correct pattern: [`fixtures/site/at/whitespace-layout-ok.html`](../../../fixtures/site/at/whitespace-layout-ok.html)
