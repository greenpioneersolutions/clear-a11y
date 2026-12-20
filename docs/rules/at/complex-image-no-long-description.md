---
id: at/complex-image-no-long-description
title: Chart, diagram or map with only a short alt text
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Chart, diagram or map with only a short alt text

**Rule:** `at/complex-image-no-long-description` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A chart, graph, diagram or map whose text alternative only names it, with nothing near it that gives the information it shows:

```html
<figure>
  <img src="sales.png" alt="Sales by quarter, 2025: bar chart" />
  <figcaption>Figure 1. Sales by quarter</figcaption>
</figure>
```

axe-core passes this image: it has alt text. But a screen reader user learns that there is a bar chart, not what the sales were.

The rule looks at visible images at least 100 × 60 pixels (`img`, `role="img"`, inline `svg`, and `canvas` with a label), skipping images inside links and buttons (their alt text names the link). It reports one when all of these are true:

1. **It looks complex.** Its alt text or `title` names a chart, graph, plot, histogram, diagram, flowchart, organisation chart, infographic, schematic, floor plan, heat map or map; or only its file name does (`q3-chart.png`). Text that also says logo, icon, emoji, avatar or button is left out.
2. **The alt only names it.** Fewer than 10 words (6 when only the file name says it's a chart) and fewer than two numbers. An alt that gives the data ("Visitors by month: 120 in January, 180 in February, 240 in March") is a short description, not a label.
3. **Nothing near it describes it.** Near means inside the image's `<figure>`, or the element just before it and the two just after it. None of these is there:
   - a `longdesc` attribute or an `aria-details` that points at an element;
   - a data `<table>` or an expandable `<details>`;
   - a link to a description or the data ("Text description", "Long description", "View as table", "Download the data", a `.csv` or `.xlsx` file);
   - alt text that says where the description is ("described below", "see the table below");
   - 25 words or more in the alt, the `<figcaption>` and the `aria-describedby` text together;
   - text of 15 words or more next to it that refers to it ("The chart shows…").

Alt text that is a file name, URL or placeholder is left to [`at/alt-text-suspicious`](alt-text-suspicious.md). At most 10 findings per page.

## Who it affects

Screen reader and braille display users, and people who browse with images off, get a label for the image but not the trends, numbers, relationships or routes it shows. People with low vision who can't read small chart labels lose them too, while a text description can be enlarged.

## Tier

`needs-review`. [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) asks for a short text alternative that identifies a complex image plus a long description that gives its information (technique [G92](https://www.w3.org/WAI/WCAG22/Techniques/general/G92)). Whether a short alt is enough is a judgment call: a simple chart with one point to make, or a map that only shows where one shop is, may be fine. It asks: "Does the text alternative …, with what is near the image, give everyone the information this chart shows?"

## Evidence

`evidence.data` has the text alternative, the kind of image (`kind`), whether that came from the text alternative or the file name (`kindFrom`), the number of describing words found (`words`) and the figure caption, if any.

## How to fix

Keep the short alt, and add a long description next to the image: a data table, a paragraph, or a link to a page with the description. Tie it to the image with a `<figure>` or `aria-describedby`.

```html
<figure>
  <img src="sales.png" alt="Sales by quarter, 2025: bar chart" />
  <figcaption>Figure 1. Sales by quarter, with the numbers in the table below.</figcaption>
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

For a diagram or map, describe it in text and point to it:

```html
<svg role="img" aria-label="Organisation chart of the support team" aria-describedby="org">…</svg>
<p id="org">Ana Ruiz leads the support team. Three team leads report to her: …</p>
```

## Examples

- Barrier: [`fixtures/site/at/complex-image-no-long-description.html`](../../../fixtures/site/at/complex-image-no-long-description.html)
- Correct pattern: [`fixtures/site/at/complex-image-no-long-description-ok.html`](../../../fixtures/site/at/complex-image-no-long-description-ok.html)
