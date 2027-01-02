---
id: visual/graphic-contrast
title: Informative graphic has low contrast
engine: engine-visual
wcag: [1.4.11]
tier: needs-review
---

# Informative graphic has low contrast

**Rule:** `visual/graphic-contrast` · **WCAG:** 1.4.11 · **Tier:** `needs-review` · **Engine:** `engine-visual`

## What it catches

A graphic with an accessible name that has no part with 3:1 contrast against the colors next to it, or a chart with one faint part: a pale data line next to a dark axis, say. For example, a status icon drawn in pale green on white, or a chart whose bars are pale blue:

```html
<p>
  <svg role="img" aria-label="Delivered" viewBox="0 0 24 24">
    <path d="M7 12.5l3.5 3.5L17 9" fill="none" stroke="#a8d5a8" stroke-width="3" />
  </svg>
  Order 1042
</p>
```

The check mark is about 1.6:1 on white, and it is the only thing that says the order was delivered.

It looks at:

- inline `<svg>` with an accessible name (`aria-label`, `aria-labelledby` or a `<title>` child), with no role or with `role="img"`, `"graphics-document"` or `"graphics-symbol"`;
- `<img>` icons whose source is an SVG file or an SVG `data:` URL, 64 CSS px or smaller on each side, with non-empty `alt`;
- elements with `role="img"` and a name: a `<canvas>` chart, or a graphic built from child elements;
- `<img>` and `<canvas>` elements whose name calls them a chart or a graph ("Refunds per month, line chart: …"), raster or not;
- the SVG icon (inline, or an SVG shown with `<img>` at most 64 px on a side) that is all an icon-only link shows: a link (`a[href]` or `role="link"`) with no text and a name from `aria-label`, `aria-labelledby` or `title`. As for icon-only buttons, text the page hides with a clip (an `sr-only` class) counts as text, so a link that names itself that way isn't measured yet. The link's name is quoted. An `aria-hidden` on the icon itself doesn't leave it out: it hides the icon from screen readers, not from the eye.

A chart drawn in a pale colour next to a dark axis still has a strong part, so the whole-graphic measurement passes it. Charts are then measured part by part:

```html
<svg
  role="img"
  aria-label="Returns per month: 14 in January, 20 in February, …"
  viewBox="0 0 480 240"
>
  <line x1="40" y1="200" x2="460" y2="200" stroke="#333333" stroke-width="2" />
  <polyline points="70,160 150,110 230,140" fill="none" stroke="#a6c8e8" stroke-width="3" />
</svg>
```

The axis is about 12.6:1 on white, the data line about 1.7:1. The finding names the line, its colour and its ratio.

## Who it affects

People with low vision, and anyone looking at a dim screen or in glare. If they can't see a status icon or the lines of a chart, they miss what it says.

## How it's measured

The engine scrolls each graphic into view and takes two screenshots of its box, as it is on screen: one with the graphic shown, one with it hidden (`visibility: hidden`). The pixels that differ are the graphic's own, and the second shot gives the exact color behind each one (the page, a card, a photo), so a light icon on a dark card is measured against the card. SVG `<text>` and `<foreignObject>` inside the graphic are hidden in both shots: they are text, measured under SC 1.4.3, and dark labels must not make a faint chart look strong. Everything is put back right after.

Each graphic pixel is rated by its contrast against the pixel behind it. The graphic's **strongest part** is the contrast its 10 strongest pixels reach (one in a thousand pixels for a large graphic). A small part such as a map pin counts, and a few anti-aliased edge pixels don't. When even the strongest part is under 3:1, the engine asks a question.

The finding's evidence holds the strongest part's ratio (`strongestRatio`), how many pixels reach 3:1 (`strongPixels`), the median ratio (`medianRatio`), the number of graphic pixels, the graphic's three most common colors with their share and their median ratio, and, when there is one, the nearest color of the same hue that has a contrast ratio of at least 3:1 (`suggestedColor`), which the fix also names.

**Part by part (#562).** When a chart's strongest part reaches 3:1, its parts are measured one by one, for at most 5 charts per page view:

- **Inline SVG charts** (a side larger than 64 px; icons are measured whole only). The engine reads the chart's drawn shapes (`path`, `line`, `polyline`, `polygon`, `circle`, `ellipse`, `rect` with a visible fill or stroke, outside `defs`, `clipPath`, `mask`, `marker`, `pattern` and `symbol`; at most 400). Shapes drawn in the same colours are one part, such as one data series with its points. Each part, up to 8, is hidden in turn and the chart is shot again: the pixels that differ are the part's, and the new shot is what is next to each one (the plot area, a gridline, the page). A part's ratio is the contrast its strongest 5% of pixels reach (at least 10 pixels), so anti-aliased edges don't make a line look faint, and the few pixels where a pale line crosses a dark axis don't make it look strong. A chart drawn in one colour has nothing more to split.
- **Raster charts** (`<img>` and `<canvas>` named as a chart). A bitmap has no shapes to hide, so its parts are its colours: the most common colour is the background, and another colour with at least 50 pixels and 0.3% of the chart is a part, rated against the background. A colour that is the soft edge of a stronger one (most of its pixels touch it) isn't a part, and neither is a tint under 1.1:1.

What isn't a part: gridlines, axes, tick marks and frames (straight horizontal or vertical lines, rects at most 2 px thick, or in a raster chart a colour that lies mostly in rows or columns it covers a fifth of), anything whose class or id (or an ancestor's inside the chart) says `grid`, `axis`, `tick`, `domain`, `guide`, `legend`, `background` or `backdrop`, a shape covering half the chart (its background), and a fill-only shape covering a quarter of it (a shaded area under a line, a pie slice). Gridlines help to read values, but the data can be understood without them, so a chart with strong data lines over pale gridlines isn't asked about. The decision is recorded in [docs/decisions/2027-01-02-graphic-parts.md](../../decisions/2027-01-02-graphic-parts.md).

The faintest part under 3:1 is asked about. The question names the part (its line, bars, points or shapes, or its colour in a raster chart) and its ratio. The evidence holds `method` (`real-pixel-parts` or `real-pixel-colors`), the whole chart's `strongestRatio`, the faint part (`faintPart`: colour, kind, number of shapes, ratio, pixels), every part measured (`parts`), and a `suggestedColor` of the same hue for the faint part, which the fix names.

It's `needs-review` because SC 1.4.11 asks 3:1 only for the parts of a graphic that people need to understand the content, and only a person can say whether a graphic, or a part of it, is needed. An AI judge won't suggest an answer until the graphics judges are measured (#165, #166).

**What is left out.** Decorative graphics: inside `aria-hidden="true"` or `inert`, an `<img>` with empty `alt`, `role="presentation"` or `role="none"`, or no accessible name. Logos and brand marks (the name, file name, id or classes say "logo", "brand", "wordmark" or "trademark"), which SC 1.4.11 leaves out. Graphics inside a button, form control or label, or inside a link that shows text: they belong to the control, and [`visual/non-text-contrast`](non-text-contrast.md) measures icon-only buttons. Raster images (PNG, JPEG, WebP, GIF) and SVG images larger than 64 px shown with `<img>`, unless their name calls them a chart or a graph: they are often photos, screenshots or illustrations of real things, which 1.4.11 doesn't cover. A `<canvas>` with no `role="img"` whose name doesn't call it a chart. A `role="img"` element with text of its own, with an `<img>`, video or frame inside, or drawn only by its own background or a background image (usually a photo). A graphic inside another graphic (the outer one is measured), graphics in frames, and a graphic that doesn't fit where it can be seen (taller than the screen or cut off by its container), since the part left out may be the strong one.

**Limits.** Icons, and graphics that aren't charts (an SVG of 64 px or less, a role="img" element built from HTML), are measured whole: an icon with one strong part and other faint parts is not reported, because which parts are needed is for a person to judge. In the whole measurement, parts are measured against what is behind the whole graphic, not against each other, so a faint glyph on a pale badge inside the same SVG is measured against the page; the part measurement does rate each chart part against the parts next to it. The part measurement leaves things out on purpose, so it misses some faint data: a step chart or a flat series drawn with only horizontal and vertical segments reads as a guide; pie slices and shaded areas aren't measured (adjacent slices need 3:1 between them, which this doesn't check); in a raster chart, tall bars and wide flat lines read as guides, and a pale data colour that touches a darker one along most of its length reads as its edge; an SVG chart with more than 400 shapes isn't split, and only the first 8 colours of a chart are measured. A raster chart's text is one of its colours, so pale text drawn into a chart image can be the faint part (it fails 1.4.3 as an image of text too). A `<canvas>` or `<img>` is read part by part only when its name says chart or graph. Graphics are measured under the same switch (`nonTextContrast`) and cap (`maxNonTextCandidates`) as controls; graphics past the cap mark the page view incomplete. Measurement assumes device scale factor 1, which is what the runner uses.

## How to fix

Draw the parts people need in a color with a contrast ratio of at least 3:1 against what is next to them:

```css
/* Before: about 1.6:1 on white */
.status-icon {
  stroke: #a8d5a8;
}
/* After: about 6.6:1 on white */
.status-icon {
  stroke: #1d6b2f;
}
```

For a chart, make the bars, lines or points that carry the data at least 3:1 against the background, or add the values as visible text or a table next to the chart. If the graphic is only decoration, hide it from assistive technology (`aria-hidden="true"`, or `alt=""` on an `<img>`), and it is no longer asked about.

## WCAG

[SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) (AA): the parts of graphics required to understand the content have a contrast ratio of at least 3:1 against adjacent colors. See the Understanding document's section on graphical objects and technique [G207](https://www.w3.org/WAI/WCAG22/Techniques/general/G207).

## Examples

- Barrier: [`fixtures/site/visual/graphic-contrast.html`](../../../fixtures/site/visual/graphic-contrast.html) (a pale status icon, a chart with pale bars and dark labels, a pale SVG icon shown with `<img>`)
- Barrier, part by part: [`fixtures/site/visual/graphic-contrast-parts.html`](../../../fixtures/site/visual/graphic-contrast-parts.html) (a pale data line under a dark axis in SVG and on a canvas named as a line chart, and the pale icon of an icon-only link)
- Correct pattern: [`fixtures/site/visual/graphic-contrast-ok.html`](../../../fixtures/site/visual/graphic-contrast-ok.html) (a strong status icon and chart, a light icon on a dark card, and a pale logo, decorative wave and empty-alt icon that are not measured)
- Correct pattern, part by part: [`fixtures/site/visual/graphic-contrast-parts-ok.html`](../../../fixtures/site/visual/graphic-contrast-parts-ok.html) (a dark data line over pale gridlines in SVG and on a canvas, and a clear icon-only link)
