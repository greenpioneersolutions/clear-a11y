---
id: widgets/treegrid-keyboard
title: Treegrid rows can be reached and opened with the keyboard
engine: engine-widgets
wcag: [2.1.1, 4.1.2]
tier: violation
---

# Treegrid rows can be reached and opened with the keyboard

**Rule:** `widgets/treegrid-keyboard` · **WCAG:** 2.1.1, 4.1.2 · **Tier:** `violation` · **Engine:** `engine-widgets`

## What it catches

A treegrid (`role="treegrid"`) is a table whose rows open and close, like threaded mail, a file list with folders or a budget with sub-items. The [ARIA Authoring Practices treegrid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/treegrid/) gives it one Tab stop. Up and Down Arrow move between rows. Right Arrow opens a closed row (or moves into its cells), and Left Arrow closes it. `aria-expanded` on the row says whether its child rows are shown. When only cells take focus, Enter on the first cell opens and closes the row.

The engine focuses each treegrid's Tab stop and presses Down Arrow twice. Then, on a fresh page, it focuses the first closed row (`aria-expanded="false"` on the row, or on a cell or button in it) and presses Right Arrow, Enter and Space, stopping at the first key that opens it. Only when no key opens the row does it click the row's first cell. It reports:

- **A treegrid nothing in the Tab sequence reaches** while it has rows to open (SC 2.1.1, `violation`). With no rows to open, it asks whether the treegrid is really a static table.
- **Rows Down Arrow doesn't reach** (SC 2.1.1, `violation`): Down Arrow doesn't move to another row, and rows with `tabindex`, a control or `aria-expanded` are not in the Tab sequence either.
- **A row that only a click opens** (SC 2.1.1, `violation`): Right Arrow, Enter and Space do nothing, but a click shows its child rows.
- **`aria-expanded` that doesn't follow** (SC 4.1.2, `violation`): a key shows the child rows, but `aria-expanded` stays `"false"`, so screen readers announce the row as closed.

For review (`needs-review`):

- a row that takes focus and opens with Enter or Space but not Right Arrow;
- a treegrid where every row is its own Tab stop and Down Arrow does nothing;
- a treegrid where Down Arrow does nothing and rows with no control can't be focused.

**Limits.** Treegrids that keep focus on the container with `aria-activedescendant` are checked for Tab and Down Arrow, but their rows aren't opened. Only the first closed row is tried. Rows whose text is on the never-press list (delete, pay, sign out...) aren't pressed or clicked. Enter and Space aren't pressed on a link, since they would follow it.

## Who it affects

- **Keyboard-only users** can't open rows that only a click opens, and can't reach rows that Down Arrow and Tab both skip, so the replies, files or line items inside are out of reach.
- **Screen reader users** rely on `aria-expanded` to know whether a row has child rows showing. When it stays `"false"` after the row opens, they are told it is closed and may never explore it.
- **Switch and voice control users** depend on the same keyboard behavior.

## How to fix

Follow the APG treegrid pattern. Keep one row (or cell) at `tabindex="0"` and the rest at `tabindex="-1"`, move focus with the arrow keys, and update `aria-expanded` in the same code that shows or hides the child rows:

```html
<table role="treegrid" aria-label="Mail threads">
  <tbody>
    <tr role="row" aria-level="1" aria-expanded="false" tabindex="0">
      <td role="gridcell">Venue for the summer party</td>
    </tr>
    <tr role="row" aria-level="2" tabindex="-1" hidden data-parent="…">
      <td role="gridcell">Re: Venue for the summer party</td>
    </tr>
  </tbody>
</table>
```

```js
grid.addEventListener('keydown', (event) => {
  const row = document.activeElement.closest('[role=row]');
  if (event.key === 'ArrowRight' && row.getAttribute('aria-expanded') === 'false') {
    setOpen(row, true); // shows the child rows and sets aria-expanded="true"
  } else if (event.key === 'ArrowLeft' && row.getAttribute('aria-expanded') === 'true') {
    setOpen(row, false);
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    moveToNextVisibleRow(row, event.key === 'ArrowDown' ? 1 : -1);
  } else return;
  event.preventDefault();
});
```

If the rows don't need to open and close, and nothing in them is operable, use a plain `<table>` instead of `role="treegrid"`.

## Examples

- Barrier: [`fixtures/site/widgets/treegrid-keyboard.html`](../../../fixtures/site/widgets/treegrid-keyboard.html) (a mail thread that only a click opens, a folder Right Arrow opens while `aria-expanded` stays `"false"`, and a budget whose rows Down Arrow never reaches)
- Correct pattern: [`fixtures/site/widgets/treegrid-keyboard-ok.html`](../../../fixtures/site/widgets/treegrid-keyboard-ok.html) (an APG treegrid where rows take focus, and one where only cells take focus and Enter on the first cell opens the row)
