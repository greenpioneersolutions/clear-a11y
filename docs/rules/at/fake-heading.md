---
id: at/fake-heading
title: Text styled as a heading but not marked up as one
engine: engine-at
wcag: [1.3.1]
tier: needs-review
---

# Text styled as a heading but not marked up as one

**Rule:** `at/fake-heading` · **WCAG:** 1.3.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A short line of text that looks like a heading but is a `<div>`, `<p>` or `<span>`. The rule reports a block of text when all of these hold:

- it is short: up to 80 characters and 12 words;
- all of its text is bold (font weight 600 or more), or at least 1.25 times the size of most of the page's text;
- the next block of text starts below it (not beside it, as in a label and value row), isn't a heading, and is longer and plainer (not bold, or clearly smaller);
- it doesn't end like a sentence or a form label (`.` `,` `;` `:` `!`), and holds no link, button or field;
- it isn't mostly digits, and isn't an amount with a currency (`12 euros a month`, `From $9`): a phone number or a price shown large is not a section title;
- it doesn't label a form control or a group of them through `aria-labelledby` (the label of a custom combobox, the legend of an ARIA radio group): that is a form label;
- it isn't already a heading, a label, a legend, a caption, a list item, a table cell, or inside a data table, navigation, a page header or a page footer.

A paragraph or `<div>` inside a table used only for layout is checked like any other text: older sites lay out the whole page in tables, and their headings are often styled paragraphs (`<p class="headline">` on the W3C Before and After Demonstration pages). A table counts as layout when it has `role="presentation"` (or `none`), or none of a data table's markup: no table or grid role, no `<th>` or `scope`, no `<thead>`, caption or summary.

Up to 10 per page. Navigation, page headers and footers aren't read, and the check stops after the first 3,000 other elements on very large pages.

## Who it affects

Screen reader users skim a page by jumping from heading to heading and listing the headings. Text that only looks like a heading isn't in that list, so they don't know the section exists and can't jump to it. People who use custom styles or reader modes lose the visual cue as well.

## Tier

Styling isn't proof. Bold text above a paragraph can be an emphasized sentence, a product name or a pull quote. [Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (failure [F2](https://www.w3.org/WAI/WCAG22/Techniques/failures/F2)) fails text that is _used as_ a heading, which takes a person to decide, so the rule is `needs-review` and asks: "Is this text a heading for the content after it?"

## Evidence

`evidence.html` is the element; `evidence.data` has the text, its font weight and size, and the page's body text size.

## How to fix

Use a heading element at the level that fits the outline, and style it with CSS:

```html
<!-- before -->
<div class="section-title">Renting a plot</div>
<p><strong>Water and tools</strong></p>
<!-- after -->
<h2 class="section-title">Renting a plot</h2>
<h2>Water and tools</h2>
```

If the text isn't a heading, leave it as it is and answer "no".

## Examples

- Barrier: [`fixtures/site/at/fake-heading.html`](../../../fixtures/site/at/fake-heading.html)
- Correct pattern: [`fixtures/site/at/fake-heading-ok.html`](../../../fixtures/site/at/fake-heading-ok.html)
