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

A graphic with an accessible name that has no part with 3:1 contrast against the colors next to it. For example, a status icon drawn in pale green on white, or a chart whose bars are pale blue:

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
- elements with `role="img"` and a name: a `<canvas>` chart, or a graphic built from child elements.

## Who it affects

People with low vision, and anyone looking at a dim screen or in glare. If they can't see a status icon or the lines of a chart, they miss what it says.

## How it's measured

The engine scrolls each graphic into view and takes two screenshots of its box, as it is on screen: one with the graphic shown, one with it hidden (`visibility: hidden`). The pixels that differ are the graphic's own, and the second shot gives the exact color behind each one (the page, a card, a photo), so a light icon on a dark card is measured against the card. SVG `<text>` and `<foreignObject>` inside the graphic are hidden in both shots: they are text, measured under SC 1.4.3, and dark labels must not make a faint chart look strong. Everything is put back right after.

Each graphic pixel is rated by its contrast against the pixel behind it. The graphic's **strongest part** is the contrast its 10 strongest pixels reach (one in a thousand pixels for a large graphic). A small part such as a map pin counts, and a few anti-aliased edge pixels don't. When even the strongest part is under 3:1, the engine asks a question.

The finding's evidence holds the strongest part's ratio (`strongestRatio`), how many pixels reach 3:1 (`strongPixels`), the median ratio (`medianRatio`), the number of graphic pixels, the graphic's three most common colors with their share and their median ratio, and, when there is one, the nearest color of the same hue that has a contrast ratio of at least 3:1 (`suggestedColor`), which the fix also names.

It's `needs-review` because SC 1.4.11 asks 3:1 only for the parts of a graphic that people need to understand the content, and only a person can say whether a graphic is needed. An AI judge won't suggest an answer until the graphics judges are measured (#165, #166).

**What is left out.** Decorative graphics: inside `aria-hidden="true"` or `inert`, an `<img>` with empty `alt`, `role="presentation"` or `role="none"`, or no accessible name. Logos and brand marks (the name, file name, id or classes say "logo", "brand", "wordmark" or "trademark"), which SC 1.4.11 leaves out. Graphics inside a link, button, form control or label: they belong to the control, and [`visual/non-text-contrast`](non-text-contrast.md) measures icon-only buttons. Raster images (PNG, JPEG, WebP, GIF) and SVG images larger than 64 px shown with `<img>`: they are often photos, screenshots or illustrations of real things, which 1.4.11 doesn't cover. A `role="img"` element with text of its own, with an `<img>`, video or frame inside, or drawn only by its own background or a background image (usually a photo). A graphic inside another graphic (the outer one is measured), graphics in frames, and a graphic that doesn't fit where it can be seen (taller than the screen or cut off by its container), since the part left out may be the strong one.

**Limits.** A graphic with one strong part and other faint parts is not reported: a chart with a dark axis and pale data lines passes, because which parts are needed is for a person to judge. Parts are measured against what is behind the whole graphic, not against each other, so a faint glyph on a pale badge inside the same SVG is measured against the page. Graphics are measured under the same switch (`nonTextContrast`) and cap (`maxNonTextCandidates`) as controls; graphics past the cap mark the page view incomplete. Measurement assumes device scale factor 1, which is what the runner uses.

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
- Correct pattern: [`fixtures/site/visual/graphic-contrast-ok.html`](../../../fixtures/site/visual/graphic-contrast-ok.html) (a strong status icon and chart, a light icon on a dark card, and a pale logo, decorative wave and empty-alt icon that are not measured)
