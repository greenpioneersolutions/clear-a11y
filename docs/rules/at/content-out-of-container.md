---
id: at/content-out-of-container
title: Text shown inside a box it is not read with
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Text shown inside a box it is not read with

**Rule:** `at/content-out-of-container` · **WCAG:** 1.3.2 · **Tier:** `needs-review` (`likely` for a field's label, hint or error) · **Engine:** `engine-at`

## What it catches

Text that CSS draws inside a card, panel or fieldset while it lives somewhere else in the DOM. Typical cases:

- a "Sold out" or "New" badge rendered in a portal at the end of the page and positioned over a product card;
- a price or a status moved onto a card from another part of the markup;
- a field's hint or error message rendered after the form and positioned under its field.

Sighted users see the text as part of the box. A screen reader follows the DOM, so it reads the text somewhere else, with other content in between, and the user can't tell which box it belongs to.

[`at/reading-order`](reading-order.md) compares items that share a parent. This rule covers what that check can't see: text moved into a box that isn't its parent at all.

Engine-at reads the page once and looks for:

1. **Boxes users see as groups:** elements with visible edges, meaning a border on at least three sides, a background colour of their own, or a shadow. Controls, landmarks (`main`), navigation, dialogs, menus, listboxes, tooltips and popovers aren't boxes, and neither are boxes covering more than half the page.
2. **Moved text:** an element moved by `position: absolute`, a relative offset, a `transform` translation, or a negative margin of at least half its own size (and at least 8 px). It needs at least two letters or digits outside controls. Boxes pinned with `position: fixed` or `sticky` are left out, and so are tiny or off-screen elements (text only for screen readers, skip links), controls, overlays and hidden subtrees.

A moved element is reported when:

- the smallest box that holds at least 90% of it on screen is at least three times its size and has text of its own;
- that box neither holds it nor is held by it in the DOM;
- a screen reader reads at least 60 visible characters between the moved text and the box;
- the text was not just moved over another part of its own box (a badge over its own card's image), unless code ties it to a field in the box it lands in.

Only the outermost moved element is reported. Text moved inside it is not reported again.

## Who it affects

Blind and low-vision screen reader users. They hear "Sold out" after the delivery note, with nothing to say which product it belongs to, or reach a field's hint only after the paragraphs that follow the form.

## Tier

Most findings are `needs-review`. [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) is about order that changes meaning. A decorative label read late may not matter, while a badge that says which product is sold out does. The finding asks: "Does it belong to that box?"

It is `likely` when the code itself ties the text to a form field inside the box it is drawn in: it is the field's `<label for>`, or the field names it in `aria-labelledby`, `aria-describedby` or `aria-errormessage`. Then it certainly belongs to that box, and is read away from it.

## Evidence

`evidence.html` is the moved element. `evidence.data` has:

- `text`: the moved text;
- `movedBy`: the CSS that moves it (`position: absolute`, `position: relative (offset)`, `transform: translate`, `negative margin`);
- `shownIn` and `shownInText`: the box it is drawn in, and the start of that box's text;
- `readGap`: how many visible characters are read between the text and the box;
- `readWhere`: whether the text is read `before` or `after` the box;
- `relation` on a `likely` finding: `label`, `description` or `error`.

## How to fix

Render the text inside the box it belongs to, and position it within that box. Most portal and overlay libraries let you choose the container they render into.

```html
<!-- before: the badge is rendered at the end of the page and drawn over the card -->
<article class="card" id="summit">
  <h2>Summit grip</h2>
  <p>Waterproof boot. £120.</p>
</article>
<p>Free delivery on orders over £40.</p>
<span class="badge" style="position: absolute; top: 12px; right: 12px">Sold out</span>

<!-- after: the badge is inside the card it describes -->
<article class="card" id="summit" style="position: relative">
  <span class="badge" style="position: absolute; top: 12px; right: 12px">Sold out</span>
  <h2>Summit grip</h2>
  <p>Waterproof boot. £120.</p>
</article>
```

## Examples

- Barrier: [`fixtures/site/at/content-out-of-container.html`](../../../fixtures/site/at/content-out-of-container.html)
- Correct pattern: [`fixtures/site/at/content-out-of-container-ok.html`](../../../fixtures/site/at/content-out-of-container-ok.html)
