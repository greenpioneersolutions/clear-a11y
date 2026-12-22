---
id: keyboard/focus-order-backward
title: Focus order jumps backward
engine: engine-keyboard
wcag: [2.4.3]
tier: likely
---

# Focus order jumps backward

**Rule:** `keyboard/focus-order-backward` · **WCAG:** 2.4.3 · **Tier:** `likely` (backward jump) or `needs-review` (a column wrap back to a row Tab had already started) · **Engine:** `engine-keyboard`

## What it catches

Pressing Tab moves focus back up the page, or against the reading direction on the same row (to the left on a left-to-right page, to the right on a right-to-left page), instead of following the order people read the page in. A typical case: a form shows First name and Last name side by side with Country below, but Tab goes First name, Country, then back up to Last name.

It also asks about a quieter form of the same problem, which the W3C "Before and After" survey page logs as [F85](https://www.w3.org/WAI/WCAG22/Techniques/failures/F85): a layout table whose left cell holds the Mr./Mrs. choice and, below it, eMail, and whose right cell holds Name and, below it, Retype eMail. On screen the form reads in rows, but Tab goes Mr., eMail, then back up to Name beside the choice.

## Who it affects

Keyboard-only and switch users lose their place and may skip fields. Screen magnifier users, who only see part of the screen, have to search for where focus went.

## WCAG and tier

[2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) requires that focusable components receive focus in an order that preserves meaning and operability.

The rule claims 2.4.3 only. [1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) is about the order a screen reader reads content in, and Tab order is not that order: a positive `tabindex` (failure F44) changes where Tab goes but not what a screen reader reads, and two reversed buttons change Tab order without changing what the page means. Reading order is checked by the virtual screen reader in engine-at: [`at/reading-order`](../at/reading-order.md) and [`at/layout-table-reading-order`](../at/layout-table-reading-order.md). Until December 2026 this rule also cited 1.3.2, so on the W3C "Before and After" pages, which are scored per page, a focus-order finding could count as a 1.3.2 match without finding the reading-order barrier (#199).

The tier is `likely`, not `violation`: auditors disagree on borderline layouts, and an order can differ from the visual order and still make sense. The AI focus-order judge (S07) reviews the focus path for sense.

A column revisit (below) is `needs-review`: a two-column form read column by column has the same geometry, and only a person can tell whether the content reads across the rows or down the columns. The question shows the two stops on the row and the one below.

## How to fix

Make the DOM order match the visual order. Avoid positive `tabindex` and CSS that moves controls away from their source position (`order`, `grid-row`, absolute positioning).

```html
<!-- Before: Country is second in the DOM but placed on row 2 with CSS -->
<div id="first-name-field">...</div>
<div id="country-field" style="grid-row: 2">...</div>
<div id="last-name-field">...</div>

<!-- After: DOM order = visual order -->
<div>First name</div>
<div>Last name</div>
<div class="wide">Country</div>
```

The finding names the cause when the page sets one, and the fix guidance (`fix_guidance` in the MCP server, tickets) leads with the fix for that cause:

| `evidence.data.cause` | What the page does                                                              | Fix                                                                                                |
| --------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `positive-tabindex`   | `tabindex` above 0 on either stop (failure F44)                                 | Remove it, or use `tabindex="0"`, and order the HTML.                                              |
| `css-order`           | CSS `order` on a flex or grid item                                              | Move the element in the HTML and remove `order`.                                                   |
| `flex-reverse`        | `flex-direction: row-reverse` or `column-reverse`, or `flex-wrap: wrap-reverse` | Put the items in the HTML in drawn order; use `justify-content: flex-end` to push them to the end. |
| `grid-placement`      | `grid-area`, `grid-row`, `grid-column` or `grid-auto-flow: dense`               | Reorder the HTML to match the grid, or change the placement.                                       |
| `absolute-position`   | `position: absolute`                                                            | Move the element in the HTML next to what it is drawn with.                                        |
| `float`               | A floated box                                                                   | Move it in the HTML, or use flexbox or grid in source order.                                       |

`evidence.data.causeSelector` is the element that carries the property (a stop, one of its containers, or the flex container) and `causeProperty` the property as computed, such as `flex-direction: row-reverse`. The message names both. With no cause, the rule's own fix applies.

## How it's detected

The engine walks the real Tab order with key presses (never predicted from `tabindex`) and records each stop's box in page coordinates. `isBackwardJump(prev, next)` flags a stop that is a row above the previous one (vertical centers further apart than half the smaller height) or on the same row but more than 8 px against the reading direction. Each stop carries its own computed `direction`: on a left-to-right row the check compares left edges, on a right-to-left row it compares right edges, mirrored. Two stops on one row that read in different directions (an English phrase in an Arabic page) are not compared. The finding's `evidence.focusPath` is the full walk with `backward: true` on each flagged stop, and `evidence.data.direction` is `ltr` or `rtl`.

For each backward jump the engine reads the two stops and their containers up to the nearest element that holds both, and records the cause (above). Only properties on that path count, so a `row-reverse` elsewhere on the page is never named.

Not flagged: jumps between landmarks, dialogs or fixed/sticky bars; stops without a visible box; and a column wrap (moving up to a column that lies entirely to the right, such as the top of the second column in a two-column form).

**Column revisits** (`evidence.data.pattern: "column-revisit"`, `needs-review`). A column wrap is asked about when it goes back to a row Tab had already started: an earlier stop (`evidence.data.rowStop`) sits on the row the wrap lands on, before it in the reading direction, and every stop since then is lower on the page (`columnRevisitStart`). A two-column form has that shape too, so the engine reads the two column boxes, the children of the nearest element that holds the stop before the jump and the stop after it (`evidence.data.column` and `otherColumn`). It asks only when the three stops (the one that started the row, the one before the jump and the one after it) are all form fields (a text field, select, radio button, checkbox, slider, spin button or switch), the earlier stop is in the same column as the stop before the jump, and neither column is a group of its own: a `fieldset`, a list or list item, `section`, `article`, `aside`, `nav`, `form`, `details`, `dialog`, `figure`, a table, a grouping role (`group`, `region`, `radiogroup`, `toolbar`...), or a box that holds a heading. Billing and delivery fieldsets, and cards with headings, are read column by column and stay quiet; two cells of a layout table, or two plain `<div>` columns, are asked about. A column of links beside the content, like the site links beside the headlines on the W3C "Before and After" survey's "before" home page, is read column by column, so Tab going down the links and then back up to the first headline is the expected order and isn't asked about.

Also not flagged: two independent links that `float` swapped on one row (#196). Both stops are links, each carries its own `float` (nothing else on their path explains the move: no positive `tabindex`, CSS `order`, flex or grid placement, absolute positioning or floated container), and neither is named as a step in a sequence (previous, next, back, forward, first, last, older, newer, earlier, later, step, continue). One floated link beside one in normal flow is still reported, as on the GDS "Focus order in wrong order" page. Two links to separate pages read the same in either order, so the order keeps its meaning and operability, which is what 2.4.3 asks. The GDS "Content identified by location" page has this shape: "Taylor Swift" has `float: right` and comes first in the HTML, "Ed Sheeran" has `float: left`. A pager whose "Next page" comes before "Previous page" is still reported.

Also not flagged: a return from nested navigation. Each stop records the list items (`li`, `role="listitem"`, `role="treeitem"`) and `<details>` elements that hold it. When Tab leaves a sub-menu or sub-panel inside one list item and moves up to a later sibling of that item, the jump follows the menu's structure, like the W3C "Before and After" demo header, whose current item holds a sub-panel drawn below the menu row. `isReturnFromNested` still reports it when the sibling is drawn before the open item (CSS `order`, `row-reverse`): the move must be forward from the open item's own link or button, or, when it has none, from the stop before focus went into the item.

## Limitations

- On one row, stops that read in different directions (mixed `dir`) are not compared; the AI judge and people decide.
- A cause is named only when a property on the two stops' path explains it. Other ways of moving boxes (negative margins, `transform`, `direction` set on one container) give a finding with no cause, and the rule's own fix.
- Masonry and multi-column layouts where a column wrap lands partly to the left can be flagged.
- Two plain `<div>` columns of form fields with no heading, read column by column on purpose, get the column-revisit question. A heading or a `fieldset` on each column marks them as groups.
- Column revisits are asked about only for form fields. Links or buttons laid out in rows that Tab crosses down and back up, such as a table of link cells meant to be read across, are not.
- The return from nested navigation is read from list items and `<details>`. A sub-panel built from plain `<div>`s, outside any list, is still flagged when Tab leaves it for the next item above.
- Content placed far from its trigger in the page (a menu appended at the end of `<body>`, failure F85) is not a backward jump: Tab still moves down the page. [`keyboard/focus-order-opened-content`](focus-order-opened-content.md) checks it in the states the state explorer opens.
- Two floated links whose order matters for a reason their names don't show (a ranking, steps named only by number) are not reported. Buttons and form fields swapped by `float` still are.
- A sequence made only of controls whose order carries meaning (numbered step links moved by CSS) is reported here under 2.4.3. `at/reading-order` leaves controls to this rule, so the 1.3.2 side of such a sequence is not reported on its own.

## Examples

- Barrier: [`fixtures/site/keyboard/focus-order-backward.html`](../../../fixtures/site/keyboard/focus-order-backward.html) (CSS grid placement), [`focus-order-row-reverse.html`](../../../fixtures/site/keyboard/focus-order-row-reverse.html) (`flex-direction: row-reverse`), [`focus-order-positive-tabindex.html`](../../../fixtures/site/keyboard/focus-order-positive-tabindex.html) (positive `tabindex`, failure F44), [`focus-order-nested-nav.html`](../../../fixtures/site/keyboard/focus-order-nested-nav.html) (a menu item drawn before the open one), [`focus-order-rtl.html`](../../../fixtures/site/keyboard/focus-order-rtl.html) (an Arabic page whose buttons `row-reverse` draws left to right), [`focus-order-column-revisit.html`](../../../fixtures/site/keyboard/focus-order-column-revisit.html) (a newsletter form in a layout table, Tab down the left cell before Name beside Title, `needs-review`), [`focus-order-float-pager.html`](../../../fixtures/site/keyboard/focus-order-float-pager.html) ("Next page" and "Previous page" swapped by `float`), [`focus-order-float-one-link.html`](../../../fixtures/site/keyboard/focus-order-float-one-link.html) (only one link of the backward move is floated)
- Correct pattern: [`fixtures/site/keyboard/focus-order-backward-ok.html`](../../../fixtures/site/keyboard/focus-order-backward-ok.html), [`focus-order-two-column-ok.html`](../../../fixtures/site/keyboard/focus-order-two-column-ok.html), [`focus-order-row-reverse-ok.html`](../../../fixtures/site/keyboard/focus-order-row-reverse-ok.html), [`focus-order-positive-tabindex-ok.html`](../../../fixtures/site/keyboard/focus-order-positive-tabindex-ok.html), [`focus-order-nested-nav-ok.html`](../../../fixtures/site/keyboard/focus-order-nested-nav-ok.html) (Tab returns from a sub-menu to the next item), [`focus-order-rtl-ok.html`](../../../fixtures/site/keyboard/focus-order-rtl-ok.html) (right-to-left, in source order), [`focus-order-column-revisit-ok.html`](../../../fixtures/site/keyboard/focus-order-column-revisit-ok.html) (the same form, one table row per form row), [`focus-order-column-revisit-links-ok.html`](../../../fixtures/site/keyboard/focus-order-column-revisit-links-ok.html) (a column of site links beside the headlines in a layout table), [`focus-order-float-links-ok.html`](../../../fixtures/site/keyboard/focus-order-float-links-ok.html) (two independent links swapped by `float`)
