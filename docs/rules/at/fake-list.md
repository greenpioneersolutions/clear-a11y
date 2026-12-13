---
id: at/fake-list
title: Lines styled as a list but not marked up as one
engine: engine-at
wcag: [1.3.1]
tier: likely
---

# Lines styled as a list but not marked up as one

**Rule:** `at/fake-list` · **WCAG:** 1.3.1 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

Lines of text that look like a list because each one starts with a typed bullet or number, but that aren't a `<ul>` or `<ol>`. The lines are those a sighted reader sees in one block: text split by `<br>`, or a run of one-line sibling paragraphs. The rule reports the block when it finds:

- two or more lines in a row starting with the same bullet glyph (`•`, `◦`, `▪`, `●`, `■`, `‣` and similar), but not a run of them such as a masked card number (`•••• 4242`);
- three or more lines in a row starting with the same `*`, `-`, `–` or `—` followed by a space (dashes also start lines of dialogue, so two aren't enough);
- two or more lines numbered `1.`, `2.` … (or `1)`, `2)` …) in order, starting from 1.

Text already inside a list, a table, `<pre>` or `<code>`, a form field or an editable region is left alone. Up to 10 per page; on very large pages the check stops after the first 3,000 elements outside lists, tables and code.

## Who it affects

A screen reader announces a real list ("list, 3 items"), reads each item as one, and lets people jump past the list or from item to item. Lines with typed bullets are read as plain text, often with the bullet read out ("bullet", "star", "dash"), so people don't know how many items there are or where the list ends.

## Tier

Typed bullets and numbers at the start of consecutive lines are a strong sign of a list ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html), technique [H48](https://www.w3.org/WAI/WCAG22/Techniques/html/H48)), but a person may still decide the lines aren't a list, so the rule is `likely`, not `violation`.

## Evidence

`evidence.html` is the block; `evidence.data` has the marker, the number of items and the first five items.

## How to fix

Use a list, and let it draw the bullets or numbers:

```html
<!-- before -->
<p>• 100 g plain flour<br />• 2 large eggs<br />• 300 ml milk</p>
<p>1. Whisk the batter.</p>
<p>2. Leave it to rest.</p>
<!-- after -->
<ul>
  <li>100 g plain flour</li>
  <li>2 large eggs</li>
  <li>300 ml milk</li>
</ul>
<ol>
  <li>Whisk the batter.</li>
  <li>Leave it to rest.</li>
</ol>
```

Style the markers with CSS (`list-style`, `::marker`) if they need to look different.

## Examples

- Barrier: [`fixtures/site/at/fake-list.html`](../../../fixtures/site/at/fake-list.html)
- Correct pattern: [`fixtures/site/at/fake-list-ok.html`](../../../fixtures/site/at/fake-list-ok.html)
