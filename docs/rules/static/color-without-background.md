---
id: static/color-without-background
title: Text color set without a background color
engine: engine-static
wcag: [1.4.3, 1.4.8]
tier: needs-review
---

# Text color set without a background color

**Rule:** `static/color-without-background` · **WCAG:** 1.4.3, 1.4.8 · **Tier:** `needs-review` · **Engine:** `engine-static`

## What it catches

A page that sets colors with HTML attributes, where an element with visible text gets only half of a color pair from them. This is W3C failure [F24](https://www.w3.org/WAI/WCAG22/Techniques/failures/F24): specifying foreground colors without specifying background colors, or the other way round. The engine reads these attributes:

- `<font color>` and `<basefont color>` (a text color);
- `<body text>` (the page's text color);
- `bgcolor` on `<body>`, tables, rows and cells (a background color);
- `background` on `<body>`, tables, rows and cells (a background image).

It asks about the page when an element with visible text:

- sets a text color in HTML and draws no background color or image of its own, such as `<font color="#FFFFFF">`;
- sets a background color in HTML and no text color of its own (in HTML or in CSS), such as `<body bgcolor="white">` alone, or `<table bgcolor="white">` whose text color comes from `<body text>`;
- sets a background image in HTML with no background color, such as `<td background="marker.gif">`.

`<body text="#000000" bgcolor="#ffffff">` is a complete pair, and so is a `bgcolor` cell whose text color is set in CSS on the same cell. Elements with no visible text (spacer cells with a border image) are left alone.

There is at most one question per page. It points at the first element other than `<body>` (or at `<body>` when that is the only one), and `evidence.data.elements` lists up to five of them, each with its color attributes and what is missing, with the total in `evidence.data.count`.

**What it leaves alone.** Colors set only in CSS. CSS colors are inherited on purpose: most pages set `body { color: #222 }` and leave the background to the browser's white canvas. Read element by element, F24 would ask about nearly every page, and a prototype of that reading asked about 92 of the 123 correct-pattern pages we had at the time while finding nothing on the pages it was meant for. Contrast that is too low as drawn is a different barrier, measured by [`color-contrast`](color-contrast.md) and the visual layer.

## Who it affects

People with low vision, and people with dyslexia or other reading difficulties, often pick their own text and background colors: light text on a dark background, or dark text on a cream background. They do it with browser color settings, a user style sheet, or an extension. When a page sets only one half of a pair, their other half fills the gap. Their light text lands on the page's white table, or the page's dark text lands on their dark background, and the text disappears.

[Understanding 1.4.8 Visual Presentation](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html) asks that users can select foreground and background colors. F24 is listed as a failure of SC 1.4.3, 1.4.6 and 1.4.8. 1.4.6 and 1.4.8 are level AAA; the rule cites 1.4.3 and 1.4.8.

## Tier

`needs-review`. Whether a half-set pair hides text depends on the colors a reader picks and on what else the page sets, so a person checks. The question asks them to apply their own text and background colors (for example, light text on a dark background in a user style sheet) and look at the listed elements. It is never `violation`: the drawn colors may have plenty of contrast.

## How to fix

Set colors in CSS, and set the text color and the background color together on the same element. Give every background image a background color the text can be read on when the image doesn't load.

```html
<!-- Before -->
<body bgcolor="#ffffff">
  <p><font color="#1f3a5f">From 6 January the library opens at 9:30.</font></p>
  <table bgcolor="white">
    …
  </table>
</body>

<!-- After -->
<style>
  body {
    color: #1a1a1a;
    background-color: #ffffff;
  }
  .notice {
    color: #1f3a5f;
    background-color: #ffffff;
  }
  .hours {
    color: #1a1a1a;
    background-color: #ffffff;
  }
  .banner {
    color: #ffffff;
    background: #1f3a5f url(banner.png);
  }
</style>
```

## Examples

- Barrier: [`fixtures/site/static/color-without-background.html`](../../../fixtures/site/static/color-without-background.html) (`<body bgcolor>` with no text color, and a notice in `<font color>` with no background)
- Correct pattern: [`fixtures/site/static/color-without-background-ok.html`](../../../fixtures/site/static/color-without-background-ok.html) (`<body text bgcolor>`, a `bgcolor` cell with its text color in CSS, and a notice colored in CSS)
- The W3C Before and After Demonstration's inaccessible pages (`fixtures/external/w3c-bad`) list F24 under 1.4.3; their accessible versions set every color in CSS and get no question.
