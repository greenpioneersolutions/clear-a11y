---
title: Images of text in source (1.4.5)
engine: repo-eslint
wcag: [1.4.5]
---

# Images of text in source (1.4.5)

**Rule:** `repo/images-of-text/image-of-text` (`needs-review`) · **WCAG:** 1.4.5 · **Engine:** `repo-eslint` (repo scans of React, Preact and Vue components and, with `--trust-repo-plugins`, Angular templates)

## What it catches

Words shown as a picture when they could be real text, found in your components' source with exact file and line: a heading drawn as a graphic, navigation links made of images, an image button, a promotion drawn as an SVG.

```tsx
<a href="/boots"><img src="/img/nav_boots.gif" alt="Boots" /></a>
<button type="submit"><img src="/img/btn-subscribe.png" alt="Subscribe" /></button>
<img src="/img/promo-free-returns.svg" alt="Free returns, always" />
```

It reads `<img>`, `<input type="image">` and next/image's `<Image>`, and finds the image file their source names: a literal path (`/img/nav_boots.gif`, `@/assets/heading.png`), an imported image (`import heading from './heading.png'`, then `src={heading}` or `src={heading.src}`) or `require('./heading.png')`. It then uses the markup signals of the runtime rule [`at/image-of-text`](../at/image-of-text.md) that source can show, with engine-at's own functions (`@clear-a11y/engine-at/images-of-text`) for file names, sentences and exemptions:

1. **SVG text.** The source is an SVG file in the repo that draws words in `<text>` or `<foreignObject>`. SVG files are read as text, once per scan: a relative path is resolved from the component's own file, and a public path (`/img/promo.svg`) or an alias (`@/assets/promo.svg`) matches the file whose path ends with it, nearest the component first.
2. **The only content of a link, button or heading.** The image is all a link (`<a>`, `Link`, `NuxtLink`, `router-link`), button or heading shows, and its file name says it is text (`btn-subscribe.png`, `nav_boots.gif`), or its written `width` and `height` make it a wide line (at least 1.6 times as wide as tall, at most 100 pixels tall) and its alt is one to six words.
3. **A sentence for alt text.** Alt text that reads as a printed sentence, on the only content of a heading or a button, or on an image whose written size is banner-shaped (at least twice as wide as tall).
4. **A file name that says text.** A file name with a word such as `nav`, `btn`, `heading`, `title`, `caption` or `text` (`heading-offers.png`, `textimage.jpg`), unless its written size is not wide.

Source doesn't show an image's rendered size, so the shape checks of the runtime rule only apply when `width` and `height` are written as numbers. To stay quiet without them, more is left out than on a page:

- logos, brand names, charts, maps, diagrams, photos and screenshots, named in the alt, title, file name, `id` or `class` (also `brand` and `masthead` in an `id` or `class`);
- the first image in a `<header>`, and an image in a link to the home page (`href="/"`), unless its alt is "Home";
- images in a `<figure>`;
- file names that say icon or decoration (`icon`, `arrow`, `chevron`, `close`, `menu`, `spinner`, `avatar`, `bg`, `background`, `divider`, `pattern`, …): the runtime rule leaves these out by their size;
- a short alt on an image in a button or link whose file name doesn't say text and whose size isn't written (`<button><img src="search.svg" alt="Search"></button>` is usually an icon);
- an image whose source is an expression the rule can't follow (`src={product.image}`), and images with spread props.

The canvas and nearby-text signals of the runtime rule need a rendered page, so only a URL scan has them.

## Who it affects

People with low vision who enlarge text, change its font, colour or spacing, or turn on high contrast, and people with dyslexia who use a reading font. Text in an image can't be restyled, reflowed or translated, and it blurs when enlarged.

## How to fix

Use real text styled with CSS (web fonts, colours, backgrounds, shadows) instead of a picture of the words. For a link, button or heading, put the words in the element and style them:

```tsx
<a href="/boots" className="nav-link">Boots</a>
<button type="submit">Subscribe</button>
<p className="promo">Free returns, always</p>
```

Keep an image only for a logo or brand name, or when the particular look of the text is essential. Each finding is a question with that context: could the words be real text styled with CSS? When the image is all a link, button or heading shows, the finding's `fix` names the words to write as text, and `evidence.data` has the `signal` and the `words` it read (the SVG text or the alt).

## Examples

- Barriers: [`fixtures/repos/context-images-sample/apps/react-store/src/components/PromoNav.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/PromoNav.tsx) (an image link, an image button and an SVG that draws a promotion), [`SaleHeading.vue`](../../../fixtures/repos/context-images-sample/apps/vue-store/src/components/SaleHeading.vue) (a heading image and an imported SVG banner)
- Correct patterns: [`PromoNavOk.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/PromoNavOk.tsx) (text links, a logo and an icon next to its text), [`SaleHeadingOk.vue`](../../../fixtures/repos/context-images-sample/apps/vue-store/src/components/SaleHeadingOk.vue)

References: [Understanding 1.4.5 Images of Text](https://www.w3.org/WAI/WCAG22/Understanding/images-of-text.html), technique C22. How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
