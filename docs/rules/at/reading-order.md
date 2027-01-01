---
id: at/reading-order
title: Reading order differs from the visual order
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Reading order differs from the visual order

**Rule:** `at/reading-order` · **WCAG:** 1.3.2 · **Tier:** `needs-review` (`likely` for numbered steps) · **Engine:** `engine-at` (virtual screen reader; float columns from the DOM)

## What it catches

A group of items that CSS shows in a different order than the DOM. Screen readers follow the DOM, so they read the items in a different order than sighted users see them. The rule looks at two kinds of move:

- **Flex and grid** (the fast path): a reversed flex direction (`row-reverse`, `column-reverse`), the `order` property, explicit grid placement or `grid-auto-flow: dense` on the container's children.
- **Floats, positioning and transforms** (by geometry): children that are floated, absolutely positioned, moved by a relative offset, or translated with `transform`, by at least half their own size. This catches the pattern of three steps floated right, which shows the last one in the DOM first, and blocks placed with `position: absolute` in another order than they are written.

For each container, the rule compares the order the virtual screen reader speaks the moved children in with their order on screen: top to bottom, then along the line in the container's writing direction (left to right, or right to left on a right-to-left page, so a row floated right on an Arabic or Hebrew page is in order). It reports only containers where the two differ, so a moved item that still ends up in reading order is fine. `evidence.data.reorderedBy` names the CSS that moved them.

### One box moved among the rest

Often only one child is moved: a warning given `order: -1` so it shows above the steps it is about, a box given `order: 1` so it shows last, or one grid item placed in an explicit row or column while the rest are placed automatically. When `order` or explicit grid placement moves some children of a flex or grid container, the rule compares the moved children with their unmoved siblings too, so a lone `order: -1` that draws a warning above the steps is read as the last item and shown as the first. The spoken order and the on-screen order then list every child with something to say, moved or not.

To keep this quiet where the order doesn't change:

- It reports the container only when a moved child is read on a different side of another child than it is shown. A lone `order: 1` on the last child, or `order: -1` on the first, changes nothing, and neither do unmoved siblings that happen to sit out of line with each other.
- Children with nothing to say take no part: hidden ones, ones with no text, and purely decorative ones (only symbols such as `❦`, `•` or `—`, or an element with a role and no name, such as a separator). An ornament moved above a heading changes nothing a reader takes in.
- A moved picture with no words of its own doesn't count as a move: a card whose photo is drawn above its heading with `order: -1`, while the heading comes first in the DOM, is a common and sound pattern.
- Unmoved siblings that are pinned or out of the flow (`position: fixed`, `sticky` or `absolute`), landmarks, dialogs, menus and popovers (or boxes holding one), and tiny or off-screen boxes are left out, as above. A landmark moved on its own (a sidebar given `order: -1`) doesn't bring its siblings in, and neither does a span alone (`grid-column: span 2`), which places nothing.
- When every moved child is a control on its own (a button given `order: -1` in a row of text), there is no finding: the move changes where a control sits, a focus order question ([`keyboard/focus-order-backward`](../keyboard/focus-order-backward.md), 2.4.3).

A reversed flex direction and `grid-auto-flow: dense` move every child already, so they work as before.

Some moves are left out on purpose, because their place on screen is not a reading sequence:

- boxes pinned with `position: fixed` or `sticky` (page headers, sidebars, cookie banners, chat buttons);
- landmarks (`nav`, `aside`, `main`, `header`, `footer` and their roles) and boxes holding one, dialogs, menus, listboxes, tooltips and popovers;
- controls, and boxes whose only text is inside controls or is a control's own label (Tab order is checked by [`keyboard/focus-order-backward`](../keyboard/focus-order-backward.md)). This holds for every kind of move: a reversed row of buttons (`Continue`, `Back`), links, or form fields placed with grid with their labels (`First name`, `Country`, `Last name`). Each of them says what it is wherever a screen reader reads it, so their order is a focus order question (2.4.3), not a change of meaning. Numbered controls ("Step 1", "Step 2") read out of sequence are still reported, and so is a box holding a heading, an image or text of its own next to a button;
- tiny or off-screen boxes (text only for screen readers, skip links), and boxes with no text, like images;
- multi-column layout (`columns`), which keeps the DOM order column by column.

A control whose own name is reordered is reported by [`at/announcement-order`](announcement-order.md) instead.

### Columns built from floats row by row (F1)

The W3C "Before and After" news and home pages show stories as columns, a headline over each story, but build them one row at a time: the headlines are floated left and right, then the stories under them. Every box is in order along its own row, so the check above sees nothing wrong. A sighted reader reads each column top to bottom, while a screen reader reads across: both headlines, then both stories, so each story comes after the other story's headline.

Engine-at also reads every floated box with text from the DOM, groups the floats whose rows share a parent (one wrapper per row, or one container for the whole grid), and reports the group when:

- a box is the heading of the text right under it in its column: it is a heading in the markup (or holds only headings), or it is short text in bold over text that isn't, or clearly larger (the same thresholds as [`at/fake-heading`](fake-heading.md)); and the text under it is plain text of at least four words, longer than the heading, with words outside links;
- in reading order, another column's box comes between the heading and that text, and at least one of those boxes sits beside the heading on its row.

A column or a story floated as one box (heading and text together, as in the correct pattern) is read in full, so it never matches. Neither does a grid of alike cards floated row by row, where no box is the heading of the one under it, nor short menu items. Boxes as wide as most of the group span the columns and are left out, and so are floats in navigation, menus, dialogs and popups. The finding is on the row when every box involved shares it, otherwise on the element holding the rows. It is always `needs-review`: whether the columns are meant to be read top to bottom is for a person to decide. This part reads the DOM in the engine's sequence checks, not with the virtual screen reader, so `"virtualScreenReader": false` leaves it on.

### At the narrow layout

Sites often move content only on small screens: a `max-width` media query that reverses a row, sets `order` or places grid items by area. The default scan reads the page at one desktop viewport, where the order is still fine. So, once per page, the runner also lays the page out at 320 × 256 CSS px (the size 1.4.10 Reflow names, and the width of a small phone) and runs this check there with the same virtual screen reader.

- It runs in the default state at the scan's first viewport, and only when that viewport is wider than 320 px and no scan viewport is 320 px wide or narrower (the scan then reads the narrow layout itself). It doesn't run at recorded flow steps.
- A quick look at the loaded page skips it when no width media query or container query sets a property that can move boxes (`order`, flex direction, grid placement, `float`, positioning, `transform`, `display`, writing direction) and no inline script reads the window size. Most pages skip the extra page load.
- Its findings have `page.viewport` set to `320px`, the same tier and question as above, and a message and question that start with "At 320 CSS px wide". `evidence.data.layout` holds the width and height, and the scan viewport the pass ran from. The screenshot crop shows the narrow layout.
- A container this rule already reports at a scan viewport isn't reported again at 320 px: only an order that differs at the narrow layout alone gets a second finding.
- The pass logs how long it took for each page it ran on (`engine-at: reading order at 320 CSS px on … took … ms`).

Turn it off with `"at": { "narrowReadingOrder": false }` (it is also off with `"virtualScreenReader": false`). Columns built from floats (above) are checked at the scan viewport only.

Found by the **virtual screen reader**: engine-at loads [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) into the page (offline, nothing is fetched) and reads the page the way a screen reader's virtual cursor does. It is a model of a screen reader, not a real one, so this rule never reports a `violation`. Turn it off with `"at": { "virtualScreenReader": false }`.

## Who it affects

Blind screen reader users, who hear step 3 before step 1, or a price before the product it belongs to. Keyboard focus order follows the DOM too, so sighted keyboard users can be confused as well (focusable items are checked separately by `keyboard/focus-order-backward`).

## Tier

Most findings are `needs-review`: [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) only fails when the different order changes the meaning. Three independent product cards in any order are fine; numbered steps are not. The finding asks: "Does reading these items in this order change their meaning?"

When every moved item is numbered (`1.`, `Step 2`, `Third`, `Finally`), the screen shows the numbers in sequence and the screen reader reads them out of sequence, the change of meaning is not in doubt, so the finding is `likely` and asks nothing. Items with no number of their own ("Then", "Next") or two items with the same number keep it a question. The virtual screen reader is a model, so the rule is never a `violation`.

Before it asks, the rule weighs what the moved items hold, and the question says what it found (`evidence.data.meaning`):

| `meaning`           | When                                                                                                                                                                                                                                                                                                                    | Finding                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `numbered`          | Numbered items shown in sequence and read out of it.                                                                                                                                                                                                                                                                    | `likely`, no question.                                      |
| `continuation`      | On screen, one item's text runs on into the next, and the screen reader reads the two apart. The first ends with a colon, or ends mid-sentence (a comma, a dash or a word, no full stop) before text that starts with a lowercase letter: "If nobody is home to sign for it," then "the parcel goes back to the depot". | `needs-review`, asked about those two items (`from`, `to`). |
| `text-among-fields` | Text moved among form fields (a hint or an instruction) is read next to a different field than the one it is shown with.                                                                                                                                                                                                | `needs-review`, asked about that text (`text`).             |
| `unclear`           | Anything else, like independent cards or a price beside a product.                                                                                                                                                                                                                                                      | `needs-review`.                                             |

Moved items that are all controls on their own (buttons, links, form fields with their labels) give no finding, as described above.

## Evidence

`evidence.announcement` is the spoken order; `evidence.data` has `spokenOrder`, `visualOrder`, `reorderedBy` (the CSS that moved them, for example `float: right` or `position: absolute`), `direction` (`ltr` or `rtl`) and, from the virtual screen reader, `meaning` (see the table above, with `from` and `to` for a split sentence and `text` for text among fields). A `likely` finding also has `sequence`. `itemBoxes` holds each item's box (`x`, `y`, `width`, `height` in page CSS px), item for item with `spokenOrder`. When screenshots are on, `evidence.screenshot` is a crop around those boxes and `screenshotClip` says which part of the page it shows, in the same units.

A finding from the narrow layout also has `layout` (`width`, `height`, `scanViewport`, `scanWidth`), and its `page.viewport` is `320px`.

For columns built from floats, `reorderedBy` is `float (columns built row by row)`, `spokenOrder` is the boxes' text in DOM order, `visualOrder` is the same text column by column, `columns` is how many columns there are, and `headingsSplit` lists each heading, the text under it and what is read in between.

The HTML report shows the two orders side by side: "Screen reader order" next to "On-screen order", as two numbered lists. Each item says where it sits in the other list ("shown 3rd", "read 1st", or "same place"), so you can answer the question without opening the page. Above the lists, the screenshot crop has each item's number in the screen reader order drawn at its top left corner, so following the numbers from 1 shows the reading order on the page itself. With JavaScript, the report's **Reading order** view lists every finding that has this comparison.

## How to fix

Write the content in the order it should be read, and don't reorder it with CSS (flex or grid order, right floats, or positioning):

When the order changes only on small screens, put the content in the DOM in the order the small layout shows it, and let the wide layout place it without reordering, for example with a sidebar that comes first in the DOM and first on the line. A media query that only stacks boxes in DOM order is fine; one that gives the boxes an `order` or grid placement that changes their sequence is what this check reports.

For columns built from floats, float each column (or each story, its heading and its text together) as one element, so the DOM holds one column after the other:

```html
<!-- before: headlines floated as one row, stories as the next -->
<div class="news">
  <h2 class="left">Heat wave linked to hot weather</h2>
  <h2 class="right">Man gets nine months for stealing a violin</h2>
  <p class="left">After three years of study…</p>
  <p class="right">The thief who took a rare violin…</p>
</div>
<!-- after: each story is one floated element -->
<div class="news">
  <article class="left">
    <h2>Heat wave linked to hot weather</h2>
    <p>After three years of study…</p>
  </article>
  <article class="right">
    <h2>Man gets nine months for stealing a violin</h2>
    <p>The thief who took a rare violin…</p>
  </article>
</div>
```

```html
<!-- before: written backwards, flipped back with column-reverse -->
<div style="display: flex; flex-direction: column-reverse">
  <p>Step 3: Drop the parcel off.</p>
  <p>Step 2: Print the label.</p>
  <p>Step 1: Choose the item.</p>
</div>
<!-- after -->
<ol>
  <li>Choose the item.</li>
  <li>Print the label.</li>
  <li>Drop the parcel off.</li>
</ol>
```

## Examples

- Barrier: [`fixtures/site/at/reading-order.html`](../../../fixtures/site/at/reading-order.html)
- Correct pattern: [`fixtures/site/at/reading-order-ok.html`](../../../fixtures/site/at/reading-order-ok.html)
- Barrier (floats and absolute positioning): [`fixtures/site/at/reading-order-float.html`](../../../fixtures/site/at/reading-order-float.html)
- Correct pattern: [`fixtures/site/at/reading-order-float-ok.html`](../../../fixtures/site/at/reading-order-float-ok.html)
- Barrier (a sentence split by the reading order): [`fixtures/site/at/reading-order-sentence.html`](../../../fixtures/site/at/reading-order-sentence.html)
- Correct pattern: [`fixtures/site/at/reading-order-sentence-ok.html`](../../../fixtures/site/at/reading-order-sentence-ok.html)
- Barrier (columns built from floats row by row, F1): [`fixtures/site/at/reading-order-float-columns.html`](../../../fixtures/site/at/reading-order-float-columns.html)
- Correct pattern: [`fixtures/site/at/reading-order-float-columns-ok.html`](../../../fixtures/site/at/reading-order-float-columns-ok.html)
- Barrier (reordered only below 600 px, found at 320 CSS px): [`fixtures/site/at/reading-order-narrow.html`](../../../fixtures/site/at/reading-order-narrow.html)
- Correct pattern: [`fixtures/site/at/reading-order-narrow-ok.html`](../../../fixtures/site/at/reading-order-narrow-ok.html)
- Barrier (a lone `order: -1` moves a warning above the steps it refers to): [`fixtures/site/at/reading-order-lone.html`](../../../fixtures/site/at/reading-order-lone.html)
- Correct pattern (a lone `order` that keeps its place, and one that moves only an ornament): [`fixtures/site/at/reading-order-lone-ok.html`](../../../fixtures/site/at/reading-order-lone-ok.html)
