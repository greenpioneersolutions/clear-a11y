---
id: at/mixed-direction-text
title: Right-to-left text shown in a different order than it is written
engine: engine-at
wcag: [1.3.2]
tier: needs-review
---

# Right-to-left text shown in a different order than it is written

**Rule:** `at/mixed-direction-text` · **WCAG:** 1.3.2 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Arabic or Hebrew text on a left-to-right page that the browser lays out in a different order than it is written. Browsers place mixed text with the Unicode bidirectional algorithm. Without a direction of its own, a right-to-left passage is laid out by the direction of the page. Numbers, Latin words and punctuation at its edges then join the left-to-right text around it, and can end up on the wrong side:

- a Hebrew title that ends in "W3C" shows ", W3C" at the right-hand end, where a Hebrew reader starts (the example in [H56](https://www.w3.org/WAI/WCAG22/Techniques/html/H56));
- the exclamation mark that ends a quoted Arabic title is drawn on the right, at what an Arabic reader sees as the start of the title (the example in [H34](https://www.w3.org/WAI/WCAG22/Techniques/html/H34)).
- a Hebrew price that starts with its number, "4500 ₪ לחודש" (4500 shekels a month), inside English text: the number joins the English before it and is drawn on the left of the Hebrew, so read from right to left the price comes last instead of first.

A screen reader reads the text in the order it is written, so what it says and what the screen shows differ.

Engine-at reads the text of every block that has Arabic, Hebrew, Syriac, Thaana or NKo letters, as the browser lays it out: inline elements are part of the block, a `<br>` or a nested block starts a new paragraph, and code is left out. It then looks at three kinds of passage:

- the whole block, when its text starts with right-to-left letters;
- an inline element;
- text in quotation marks.

A passage counts as right to left when its `lang` names a right-to-left language or script (`he`, `ar`, `fa`, `ur`, `ku-Arab`, ...) or its first letter is right to left (the way `dir="auto"` and `<bdi>` decide). It also needs at least two right-to-left letters, and at least as many right-to-left letters as Latin ones. For each such passage, the rule runs the bidirectional algorithm twice: once by the block's direction, as the page shows it, and once right to left, as the passage is written. When the two layouts draw different text, the passage is reported. A bracket drawn mirrored counts as the same bracket.

The rule leaves alone:

- right-to-left blocks, and blocks with `unicode-bidi: plaintext`;
- passages with their own direction: a `dir` attribute, `<bdi>`, or an isolating or embedding `unicode-bidi`. To the text around them, these count as one neutral piece;
- blocks that use explicit embedding or isolate characters (LRE, RLE, LRI, RLI, FSI, PDI and the others);
- passages that show in their written order anyway. Examples: a Hebrew word inside an English sentence, a number inside Hebrew text (the algorithm keeps it with the Hebrew), and punctuation already tied to the passage with a right-to-left mark (`&rlm;`).

It reports at most three passages per block and ten per page.

## Who it affects

People who read Arabic, Hebrew, Persian or Urdu, who see the pieces of the text in the wrong order. Screen reader users who are sighted, or who work with a sighted colleague, also get text that differs from the screen.

## Tier

Always `needs-review`. Where each piece is drawn is not in doubt: the bidirectional algorithm is deterministic. But [Understanding 1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) is about order that changes the meaning, and whether a moved full stop or product code does that is a judgment. The finding shows both orders and asks: "Does the order on screen change what the text says?"

## Evidence

`evidence.data` has:

- `read`: the passage in written order, as a screen reader reads it;
- `shownRightToLeft`: the pieces as the page shows them, read from right to left;
- `writtenRightToLeft`: the pieces as they would show with a right-to-left direction;
- `passage`: `paragraph`, `element` or `quote`;
- `moves`: what the page's direction moves, `latin`, `number` or `punctuation`;
- `lang`: the passage's language, when it has one.

## How to fix

Give the right-to-left passage its own direction:

- `dir="rtl"`, with its `lang`, on the element that holds a passage you know is right to left (H56);
- `<bdi>`, or `dir="auto"`, around text you insert and don't know the direction of, such as user names;
- a right-to-left mark (`&rlm;`) right after punctuation that ends a right-to-left passage, when you can't add an element (H34).

```html
<!-- before: ", W3C" is drawn on the wrong side of the Hebrew -->
<p>The title says "<span lang="he">פעילות הבינאום, W3C</span>" in Hebrew.</p>
<!-- after -->
<p>The title says "<span lang="he" dir="rtl">פעילות הבינאום, W3C</span>" in Hebrew.</p>

<!-- before: the "!" is drawn at the start of the Arabic title -->
<p>The title is "مفتاح معايير الويب!" in Arabic.</p>
<!-- after: a right-to-left mark keeps it at the end -->
<p>The title is "مفتاح معايير الويب!&rlm;" in Arabic.</p>
```

A page written in Arabic or Hebrew needs `dir="rtl"` on `<html>` as well as its `lang`.

## Examples

- Barrier: [`fixtures/site/at/mixed-direction-text.html`](../../../fixtures/site/at/mixed-direction-text.html)
- Barrier, a number: [`fixtures/site/at/mixed-direction-number.html`](../../../fixtures/site/at/mixed-direction-number.html)
- Correct pattern: [`fixtures/site/at/mixed-direction-text-ok.html`](../../../fixtures/site/at/mixed-direction-text-ok.html)
- Correct pattern, a number: [`fixtures/site/at/mixed-direction-number-ok.html`](../../../fixtures/site/at/mixed-direction-number-ok.html)
