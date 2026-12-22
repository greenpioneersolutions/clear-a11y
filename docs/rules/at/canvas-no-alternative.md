---
id: at/canvas-no-alternative
title: Canvas with drawn text and no text alternative
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Canvas with drawn text and no text alternative

**Rule:** `at/canvas-no-alternative` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A `<canvas>` that a script drew words on (a chart's title and labels, a score, a badge), with no accessible name, no fallback content, and the words nowhere in the text around it:

```html
<canvas id="orders-chart" width="320" height="160"></canvas>
<script>
  const ctx = document.getElementById('orders-chart').getContext('2d');
  ctx.fillText('Orders by quarter, 2025', 10, 18);
  // … bars and labels "Q1: 50", "Q2: 80" …
</script>
```

A canvas is a bitmap: screen readers can't read what is drawn on it. Rules scanners have nothing to check either, because the markup is an empty `<canvas>`.

The rule reports a visible canvas, at least 24 pixels on each side, outside links and buttons, when:

1. it has no name (`aria-labelledby`, `aria-label` or `title`) and no fallback content (no text or elements between `<canvas>` and `</canvas>`);
2. it is not hidden with `aria-hidden="true"` or `role="none"`/`role="presentation"`;
3. the page drew words on it with `fillText` or `strokeText`;
4. those words are not all in the text next to it (its `<figure>`, or its parent). Words of one or two characters (axis ticks, units) are not required.

To know what was drawn, the engine reloads the page with a small recorder that notes the strings passed to `fillText` and `strokeText` for each canvas. The page's drawing is not changed. A canvas that drew only shapes or pictures is not reported: it may be decoration. At most 10 findings per page. The same reload feeds [`at/image-of-text`](image-of-text.md), which asks about a phrase drawn on any canvas, with or without a text alternative (1.4.5).

## Who it affects

Screen reader and braille display users get nothing for the chart or badge: not the title, not the numbers, not the score. Screen magnifier users can't reflow or restyle drawn text, but a text alternative or table can be read at any size.

## Tier

`needs-review`. The drawn words are a strong sign the canvas carries information, but a person decides whether the page gives that information some other way (ACT rule [e88epe](https://www.w3.org/WAI/standards-guidelines/act/rules/e88epe/), failed example 5; [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html)). It asks: "This canvas shows …. Does it give information that screen reader users can't get anywhere else on the page?"

## Evidence

`evidence.data` has the strings drawn (`drawnText`, up to 12) and the canvas `width` and `height` in CSS pixels.

## How to fix

Give the canvas a text alternative: `role="img"` with an `aria-label`, or fallback content inside the element. For a chart, also put the numbers in a table or text next to it.

```html
<figure>
  <canvas
    id="orders-chart"
    width="320"
    height="160"
    role="img"
    aria-label="Orders by quarter, 2025: bar chart"
  >
  </canvas>
  <table>
    <caption>
      Orders by quarter, 2025
    </caption>
    <tr>
      <th scope="col">Quarter</th>
      <th scope="col">Orders</th>
    </tr>
    <tr>
      <th scope="row">Q1</th>
      <td>50</td>
    </tr>
    <tr>
      <th scope="row">Q2</th>
      <td>80</td>
    </tr>
  </table>
</figure>
```

If the canvas is decoration, hide it: `<canvas aria-hidden="true">`.

## Examples

- Barrier: [`fixtures/site/at/canvas-no-alternative.html`](../../../fixtures/site/at/canvas-no-alternative.html)
- Correct pattern: [`fixtures/site/at/canvas-no-alternative-ok.html`](../../../fixtures/site/at/canvas-no-alternative-ok.html)
