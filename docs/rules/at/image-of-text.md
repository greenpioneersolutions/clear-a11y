---
id: at/image-of-text
title: Image that may show text
engine: engine-at
wcag: [1.4.5]
tier: needs-review
---

# Image that may show text

**Rule:** `at/image-of-text` · **WCAG:** 1.4.5 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Words shown as a picture when they could be real text: a heading drawn as a graphic, navigation links made of images, an image button, a sale banner, a sentence drawn on a canvas.

```html
<nav>
  <a href="/jackets"><img src="nav-jackets.png" alt="Jackets" width="120" height="32" /></a>
</nav>
<h2><img src="heading-new-arrivals.svg" alt="New arrivals" width="240" height="40" /></h2>
```

The alt text gives screen reader users the words, so rules scanners have nothing to report. But the words on screen are pixels. The rule reads signals in the markup that an image probably shows words, and a cheap score of the image's pixels, with no OCR and no AI model:

1. **SVG text.** The image's source is an SVG (a file on the same site, or a `data:` URI) that draws words with `<text>` or `<foreignObject>`. This covers `<img>`, `<input type="image">`, `<object>`, an SVG `<image>` inside inline SVG, and CSS background images. Inline `<svg>` with `<text>` is real text and is not reported.
2. **The only content of a link, button or heading.** A short, wide image (at least 1.6 times as wide as tall, and at most 100 pixels tall) that is all there is of a link, a button or a heading, with alt text of one to six words or a file name that says it is text. `<input type="image">` counts as a button.
3. **A sentence for alt text.** A banner-shaped image (at least twice as wide as tall) whose alt text reads as a printed sentence: six or more words, a capital first letter, a full stop, question mark or exclamation mark at the end, and none of the words alt text uses to describe a picture ("written", "background", "illustration").
4. **A file name that says text.** A wide image whose file name has a word such as `nav`, `btn`, `button`, `heading`, `headline`, `title`, `caption`, `slogan` or `text` (`nav_home.gif`, `textimage.jpg`). For a CSS background image with no text or name on its element, this and SVG text are the only signals read.
5. **A decorative copy of nearby words.** A banner-shaped image marked as decoration (`alt=""`) whose file name repeats the words next to it, such as `welcome.png` beside "Welcome to our website". The words next to it are the text of the nearest of its three closest containers that has text. For an image placed straight in `<body>`, only the elements just before and after it are read, not the whole page.
6. **Canvas text.** A script drew a phrase of three or more words on a `<canvas>` with `fillText` or `strokeText`, whether or not the canvas has a text alternative. The engine reads this in the same reload as [`at/canvas-no-alternative`](canvas-no-alternative.md), with a recorder installed before the page's scripts.
7. **Pixels that look like words.** A banner-shaped `<img>` or `<input type="image">` (at least twice as wide as tall, and at least 64 × 16 pixels) whose alt text is one to 25 words, and whose pixels score 0.7 or more for looking like printed words (see "The pixel score" below). The markup alone doesn't say it shows text: this catches a PNG or JPEG banner with an ordinary file name, outside links and buttons, such as `<img src="autumn-offer.png" alt="Autumn offer: 20% off all tents">`. The alt text must read like the words shown, not describe a picture ("written", "lettering", "background"), an ornament ("decorative", "divider", "clipart") or a screen ("screen", "mockup", "preview", "dashboard").

### The pixel score

The engine draws each `<img>` and `<input type="image">` that one of the signals found, and each banner that signal 7 could apply to, on a canvas at its size on the page, averaged down to at most 120,000 pixels. It then measures what pictures of words share, with no OCR and no AI model:

- **Few colours.** A handful of colour bins (16 levels a channel) covers 90% of the pixels. A photo needs hundreds.
- **Flat areas.** Most pixels sit in an even background, with sharp steps only at the letters.
- **Two strong tones.** The darker and lighter halves of the picture are far apart in brightness.
- **Lines of strokes.** Rows that cross a line of words cross several thin strokes of a similar width, with blank columns between letters and words, and rows above and below that cross none. Bars and boxes repeat the same row many times over, which letters don't, so charts and illustrations score low.

The score runs from 0 to 1. It never makes a finding a `violation`, and on its own it never asks a question: signal 7 also needs the banner shape and alt text that could be the words. For the other signals it only ranks: a score of 0.6 or more raises the finding's confidence by 0.1, and a score under 0.2 lowers it by 0.1, so the likeliest images of text come first and the cap of 10 keeps them. An image the page may not read (from another site without CORS, which taints the canvas) or that doesn't load within the page's 3-second budget keeps the confidence its markup signal gives.

The rule leaves out:

- **Logos and brand names.** Images whose alt text, title, file name, `id` or `class` says logo (or `brand` in a class, as in `navbar-brand`), images linked to the home page (unless the alt is just "Home", a navigation item), the first image in the page's header, and images whose alt is the site's name (from `og:site_name`, `application-name` or the page title).
- **Charts, maps, diagrams, photos and screenshots,** by those words, and every image inside a `<figure>`, in this first version. A screenshot of an interface is full of text, and its pixels score high: put it in a `<figure>` or say "screenshot" in its alt text, title, file name or class, and the rule leaves it out.
- **Canvases that look like charts, games or gauges:** short labels and scores ("Rated 4.8 of 5"), more than six strings, or three or more mostly with digits.
- **Images too small for words:** under 12 pixels on a side, or narrower than 32 pixels.

At most 10 findings per page for images, and 10 for canvases.

## Who it affects

People with low vision who enlarge text, change its colours, fonts or spacing, or use a reader mode. They can do none of that to pixels: the picture blurs when it is enlarged, keeps its own colours and line breaks, and doesn't reflow. Translation tools skip it, and people who use high contrast modes may lose it against the background.

## Tier

`needs-review`. The markup says the image probably shows words, but whether it is a logo or the particular look is essential (a font sample, a signature, a historical document) is a person's call ([Understanding 1.4.5 Images of Text](https://www.w3.org/WAI/WCAG22/Understanding/images-of-text.html); ACT rule [0va7u6](https://www.w3.org/WAI/standards-guidelines/act/rules/0va7u6/), whose examples are judged by a person). The question says what the image seems to show, then asks: "Logos, brand names and text whose particular look is essential are allowed. Could the words in this image be real text styled with CSS?"

## Evidence

`evidence.data` has the `signal` (`svg-text`, `sole-content`, `sentence-alt`, `file-name`, `repeats-nearby`, `canvas-text` or `pixel-text`), the `element` (`img`, `input-image`, `object`, `svg-image`, `background` or `canvas`), the `image` URL (shortened for `data:` URIs), the rendered `width` and `height` in CSS pixels, the `text` the image seems to show when it is known (SVG or canvas text, or the alt text), and `soleContentOf` (`link`, `button` or `heading`) when the image is all of one. When the pixels were scored, `pixelScore` holds the score and `pixels` the measurements behind it (`colours`, `flat`, `contrast`, `ink`, `lines`, `stroke`, `density`, `repeat`, `gaps`). Canvas findings also list the phrases drawn (`drawnText`).

## How to fix

Write the words as text and style them with CSS (technique [C22](https://www.w3.org/WAI/WCAG22/Techniques/css/C22)). Web fonts, colours, backgrounds, borders, rounded corners and shadows cover almost every design that used to need a picture.

```html
<style>
  .tab {
    display: inline-block;
    padding: 4px 16px;
    border-radius: 4px;
    background: #1a4f8b;
    color: #fff;
    font-weight: bold;
  }
  .heading-art {
    font-family: Georgia, serif;
    font-style: italic;
    color: #7a1f1f;
  }
</style>
<nav aria-label="Shop">
  <a class="tab" href="/jackets">Jackets</a>
</nav>
<h2 class="heading-art">New arrivals</h2>
```

For a button, put the words in the button and keep any icon as decoration: `<button><svg aria-hidden="true">…</svg> Buy a gift card</button>`. For text drawn on a canvas, put it in HTML over or beside the canvas.

**The logo exception.** A logo or brand name may stay an image: its exact look is the point. Give it alt text that names the brand (and says where the link goes, if it is linked). The same goes for text whose look is essential, such as a sample of a typeface or a scan of a signed letter.

## Limits

The pixel score doesn't read the words, so it can't tell an image of text from a logo or a picture of a screen that its markup doesn't name: those are left out by their alt text, file name, class or `<figure>`, never by their pixels. It still misses a raster image of text with no alt text, an image whose pixels the page may not read, a narrow or square image of text outside links, buttons and headings, and text drawn in a CSS background image unless its file name says text. It can ask about a wide picture in a link that shows no words. Reading the words with OCR is a separate step (#174). SVG files from other sites are not fetched, at most 10 SVG files are read per page, and at most 16 images per page are scored.

## Examples

- Barrier: [`fixtures/site/at/image-of-text.html`](../../../fixtures/site/at/image-of-text.html), the sale banner in [`fixtures/site/wcag/1-4-5-images-of-text.html`](../../../fixtures/site/wcag/1-4-5-images-of-text.html), and PNG pictures of words that only their pixels show in [`fixtures/site/at/image-of-text-pixels.html`](../../../fixtures/site/at/image-of-text-pixels.html)
- Correct pattern: [`fixtures/site/at/image-of-text-ok.html`](../../../fixtures/site/at/image-of-text-ok.html), and a photo, a bar chart and a partner's logo in [`fixtures/site/at/image-of-text-pixels-ok.html`](../../../fixtures/site/at/image-of-text-pixels-ok.html)
