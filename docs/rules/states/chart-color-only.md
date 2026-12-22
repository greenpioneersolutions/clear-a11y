---
id: states/chart-color-only
title: Chart series told apart only by colour
engine: engine-states
wcag: [1.4.1]
tier: likely
---

# Chart series told apart only by colour

**Rule:** `states/chart-color-only` · **WCAG:** 1.4.1 · **Tier:** `likely` / `needs-review` · **Engine:** `engine-states`

## What it catches

A chart whose series (lines, bars, points, areas or pie slices) look the same except for their colour, so the only way to tell which line or bar is which is to match its colour with the legend. The engine reads three kinds of chart: SVG charts, bar charts built from HTML elements, and charts drawn on a `<canvas>`.

### SVG charts

The states engine reads the page as it loads, before anything is clicked. For each SVG on the page that is at least 120 by 80 pixels, it:

1. Groups the data marks into series. Marks that share one colour and one look are a series. The look is everything but the colour: line style (`stroke-dasharray`), line width, markers on the points, the shape and size of point symbols, rounded bar corners, an outline, and opacity. Axes, grid lines, ticks and the legend (anything inside an element whose class or id says `axis`, `grid`, `tick`, `domain`, `guide` or `legend`), flat horizontal or vertical rules and the plot's background are left out.
2. Leaves out series painted with a pattern or gradient (`fill="url(#hatch)"`). A pattern is a cue besides colour.
3. Leaves out series with a direct label: text with a word in it near either end of a line, or on a bar, point or slice. Axis labels don't count.
4. Tests the colours of the remaining series in grayscale. Each colour becomes the grey with the same lightness (relative luminance). [Understanding 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) counts a difference in lightness of 3:1 or more as a cue besides colour. If every pair of series stays 3:1 or more apart, the difference survives for people who see no colour, and nothing is reported.
5. Reports the chart when two or more series of the same look are under 3:1 apart in grayscale.

It also reads the legend: keys inside the SVG (in an element whose class or id says `legend`), or an HTML list or legend element in the chart's `<figure>` (or the wrappers around the SVG) and in the blocks just before and after it. A key is a small swatch (a coloured box, a `::before` box, or a small SVG shape) next to its text.

Without a legend, only lines are reported, and only in an SVG that looks like a chart (three or more text labels, or `chart`, `graph` or `plot` in its class, id or name). Bars, points and areas of many colours with no legend are usually decoration, or categories already named on an axis.

### Bar charts built from HTML elements

Some charts are plain `<div>` bars sized with CSS. The engine looks for them inside an element whose class, id or `aria-label` says `chart`, `graph` or `plot` (`class="bar-chart"`, `id="salesGraph"`, but not "paragraph", "photograph" or "graphic"), when that element holds no SVG or canvas chart. Inside it, a bar is a painted box (a background colour or image) at least 4 pixels each way, with 40 characters of text or fewer. Controls, tables, legends, boxes that hold another painted box (a track behind a bar), and small boxes next to a word (a legend swatch) aren't bars.

Bars of one colour and one look are a series. The look is the corner radius, an outline and the opacity. Bars painted with a background image (stripes, a `repeating-linear-gradient`) have a pattern and are left out, and bars with a word on them ("Online 120") are labelled. Then the series are tested exactly like SVG bars: a legend is needed, and the tiers are the same.

### Canvas charts

A canvas is a bitmap: the page can't tell the engine what it drew. For each visible canvas of at least 120 by 80 pixels that isn't hidden (`aria-hidden="true"`, `role="presentation"`), the engine takes a screenshot of the canvas and reads its colours:

- grey, white and black pixels are left out: the background, axes, grid lines and text;
- the other colours are grouped, with shades within 32 per channel;
- a group counts when it covers at least 0.2% of the canvas, and it isn't a mix of a bigger group and the background (the soft edges of anti-aliased lines). A lighter tint of another series' colour can be read as that colour's edge and left out.

The canvas is reported when 2 to 8 colours remain and two or more of them are under 3:1 apart in grayscale, and either:

- an HTML legend next to the canvas keys those colours with swatches that differ only by colour; or
- there is no such legend, and the canvas says it is a chart (`chart`, `graph` or `plot` in its class, id or name, or in its wrapper's).

It isn't reported when the legend's keys for those colours differ in shape or line style: the legend shows a cue besides colour, and the chart most likely draws it too. More than 8 colours is a picture, a heat map or a gradient. The screenshot is only read, never saved, so it is taken even with `--no-screenshots`.

When a canvas would be reported, the engine loads the page once more with a small recorder that notes, for each canvas, the stroke colour, dash pattern (`setLineDash`) and line width of every line the page draws. The page draws exactly as before. Two look-alike colours are then told apart when every line of one differs from every line of the other: one dashed and the other solid (or a different dash pattern), or one at least twice as wide ([G111](https://www.w3.org/WAI/WCAG22/Techniques/general/G111)). A series drawn partly solid and partly dashed shares the solid style with a solid series, so the two are not told apart. The canvas isn't reported when every pair of look-alike colours is told apart this way. The page is loaded again only when a canvas would be reported, so most pages aren't. Colours the page never stroked (bars and areas are filled) keep their line style unknown, and markers and filled shapes aren't read.

Up to 10 charts per page, of all three kinds.

## Tier

- `likely` when a legend keys the series with swatches that differ only by colour, no series of the group has a direct label, and no data table sits next to the chart. Then the colour is the only key to the data. SVG charts and HTML bar charts only.
- `needs-review` when some series are labelled and others aren't, a data table sits in the chart's figure or right after it, the legend keys differ in shape (a dashed line swatch for a solid line, say), or there is no legend at all. A person decides whether the colours carry information people would miss. The finding asks.
- Canvas charts are always `needs-review`. The engine sees their colours and the line styles the page drew with, but not markers, patterns or labels drawn on them.

It is never a `violation`: the engine reads computed styles or pixels and can't rule out a cue it doesn't know about, such as text around the chart that names each series by position.

## Who it affects

- People with colour blindness, who may see two or more series in the same colour. Red and green lines of the same lightness are the classic case.
- People with low vision, people using forced colours or high contrast, and anyone who prints the page in black and white or reads it on a monochrome screen or in glare.

## How to fix

Give each series a cue besides colour, and show the same cue in the legend ([WCAG technique G111](https://www.w3.org/WAI/WCAG22/Techniques/general/G111)):

- lines: a different line style (solid, dashed, dotted) or a different marker shape on the data points;
- bars, areas and pie slices: a pattern or texture fill, or an outline;
- or a direct label on each series, at the end of its line or on its bars, so nobody needs the legend.

Colours that are 3:1 or more apart in lightness also count, but this only works for two or three series.

```html
<svg viewBox="0 0 640 320" role="img" aria-label="Visits by source, January to June: ...">
  <g fill="none" stroke-width="2">
    <polyline stroke="#c81e1e" points="60,130 160,115 260,100" />
    <polyline stroke="#007800" stroke-dasharray="8 4" points="60,170 160,150 260,155" />
  </g>
  <!-- Direct labels at the ends of the lines -->
  <text x="268" y="104">Search</text>
  <text x="268" y="159">Social</text>
</svg>
```

## Evidence

`evidence.html` is the SVG, the canvas or the chart's HTML element. `evidence.screenshot` is a crop of the chart in colour, with the same crop in grayscale to its right (see [grayscale evidence](#grayscale-evidence)). `evidence.data` has:

- `drawing`: `svg`, `html` or `canvas`;
- `kind`: `line`, `bar`, `point` or `area` (not for a canvas);
- `colors`: the series colours that look alike in grayscale;
- `grayscale`: each colour and the grey it becomes (`grays`), the lowest contrast between two of them (`ratio`), `survives: false`, and the pairs under 3:1 (`collapsed`);
- `legend`: `swatch-only`, `other` or `none`, and `keys`, the legend texts that go with the colours;
- `labelled`: how many series of the group have a direct label;
- `table`: whether a data table sits next to the chart;
- `series`: per series, its colour, how many marks it has, whether it is labelled, and the selector of one mark (not for a canvas);
- for a canvas, `canvasColors`: every colour the engine read from it; `lineStyles`: `same` when the page stroked the reported colours with the same dash pattern and width, `unknown` when it didn't stroke them or the recorder couldn't run; and `strokes`, when recorded: each stroke colour, dash pattern and width the page drew with (up to 20).

## Grayscale evidence

All the 1.4.1 findings of engine-states that are `likely` or `needs-review` carry a crop of the element in colour with a grayscale copy to its right, so a reviewer sees at a glance what a person who sees no colour sees. The grayscale copy is computed from the screenshot's pixels: each pixel becomes the grey with its relative luminance. `evidence.data.screenshotGrayscale` is `true` on those findings, and the HTML report says so in the image's alt text. Up to 8 crops are taken per page, and none for a finding the engine drops as a duplicate; none when screenshots are off (`--no-screenshots`).

## Examples

- Barrier: [`fixtures/site/states/chart-color-only.html`](../../../fixtures/site/states/chart-color-only.html): a line chart with three solid lines keyed only by coloured squares (`likely`), and a grouped bar chart in purple and orange with a data table under it (`needs-review`).
- Correct pattern: [`fixtures/site/states/chart-color-only-ok.html`](../../../fixtures/site/states/chart-color-only-ok.html): solid, dashed and dotted lines labelled at their ends; solid and hatched bars; and a dark and a light line 3.35:1 apart in lightness.
- Barrier: [`fixtures/site/states/chart-color-only-canvas.html`](../../../fixtures/site/states/chart-color-only-canvas.html): a canvas line chart keyed by coloured squares in an HTML legend, and a canvas named as a line chart with no legend (both `needs-review`).
- Correct pattern: [`fixtures/site/states/chart-color-only-canvas-ok.html`](../../../fixtures/site/states/chart-color-only-canvas-ok.html): canvas lines in solid, dashed and dotted styles with a legend that draws them, and a dark and a light line.
- Correct pattern: [`fixtures/site/states/chart-color-only-canvas-dashed-ok.html`](../../../fixtures/site/states/chart-color-only-canvas-dashed-ok.html): a red solid line and a green dashed line that look alike in grayscale, keyed by plain squares and the words "solid line" and "dashed line". Only the recorded line styles tell the engine that they differ.
- Barrier: [`fixtures/site/states/chart-color-only-html.html`](../../../fixtures/site/states/chart-color-only-html.html): a grouped bar chart of `<div>` bars in purple and orange, keyed by coloured squares (`likely`).
- Correct pattern: [`fixtures/site/states/chart-color-only-html-ok.html`](../../../fixtures/site/states/chart-color-only-html-ok.html): solid next to hatched bars, and bars that say their series in text.
