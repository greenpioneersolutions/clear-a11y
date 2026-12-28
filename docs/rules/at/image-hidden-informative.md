---
id: at/image-hidden-informative
title: Informative image hidden from screen readers
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Informative image hidden from screen readers

**Rule:** `at/image-hidden-informative` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

An image whose own markup says it means something, while the same markup hides it from screen readers:

- **Alt text, then hidden.** The image has real alt text (or an `aria-label`), but also `aria-hidden="true"` (on it or an ancestor) or `role="none"`/`role="presentation"`:

  ```html
  <img src="hours.png" alt="Open Monday to Friday, 9am to 5pm" aria-hidden="true" />
  <img src="award.png" alt="Winner, Best Small Shop 2026" role="presentation" />
  ```

- **Empty alt, words elsewhere.** The image has `alt=""` (or a presentational role and no alt), but a `title` or an `aria-describedby` description gives words for it:

  ```html
  <img src="map.png" alt="" title="Map: the shop is next to the station" />
  ```

- **A logo marked as decoration.** The image's file name or folder says it is a logo (`fernway-logo.svg`, `harbour_logo.png`, `QuillPressLogo.svg`, `/logos/fernway.png`), it has `alt=""`, and no text beside it names the brand. A partner, sponsor or certification logo often tells people who runs, funds or vouches for something:

  ```html
  <h2>Supported by</h2>
  <img src="fernway-logo.svg" alt="" />
  ```

  An image whose `id` or `class` says it is a logo (`class="cert-logo"`) counts too, but only when there is no text at all beside it, because with no brand in the file name to look for, any text nearby may be its name.

- **A hidden image that is the whole page.** The image has `alt=""` (or `aria-hidden="true"`, or a presentational role) and it is the only content of the main region (`<main>` or `role="main"`): no text, and no other image, media, frame or control beside it. Outside a main region, it counts when it is the only content of the page. An image that carries the whole page can't be decoration: with it hidden, screen reader users find the page empty.

  ```html
  <header><h1>Visitors this spring</h1></header>
  <main>
    <img src="visitors-chart.svg" alt="" />
  </main>
  ```

  The image must be at least 24 pixels on its shorter side and 48 on its longer side, so a spacer or a small icon doesn't count, and it must not be named as decoration (`spacer.gif`, `hero-background.jpg`, `divider.svg`, `spinner.svg`).

The markup is valid, so rules scanners such as axe-core pass it. But the author wrote words for the image and then made sure screen readers don't get them.

The rule checks visible `img` and `role="img"` elements with an `aria-label`, at least 12 × 12 pixels, outside links, buttons and other controls. It leaves alone:

- a `role="none"` or `role="presentation"` the browser ignores (the image is focusable or has `aria-label`, `aria-describedby` or a similar attribute, so it stays exposed);
- text that says the image is decoration ("Decorative line", "ignore");
- text that is already next to the image (a logo hidden beside the company name, an icon hidden beside its word), because screen reader users already hear it. For a logo found by its file name, the text beside it counts when it says a brand word from the file name ("Fernway Trust" beside `fernway-logo.svg`), or any words when the file name has none (`logo.png`);
- a logo with `alt=""` that also has `aria-hidden="true"` or a presentational role: the author said twice that it is decoration;
- logos inside links and buttons: the link and button name rules check those, because there the logo's alt is the control's name;
- "logo" inside another word: `logout.png`, `catalogue.jpg` and `acmelogo.png` don't count, and neither does a server name such as `logo.example.com`;
- a decorative image with text around it, such as a spacer between two sentences or an ornament between paragraphs: the text carries the page.

At most 10 findings per page.

## Who it affects

- Screen reader users hear nothing for the image, so they miss opening hours, an award or a location that sighted users see.
- A `title` shows only as a tooltip when a mouse pointer rests on the image, so keyboard, touch and screen reader users don't get it either.

## Tier

`needs-review`. [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) lets decorative images be hidden, and code can't tell whether this image is decoration. The markup contradicts itself, so a person decides which half is right (ACT rule [e88epe](https://www.w3.org/WAI/standards-guidelines/act/rules/e88epe/), failed examples 2 and 3). It asks: "The author wrote … for this image and then hid it from screen readers. Does the image carry information people need?"

For a logo, whether it conveys information depends on the page: a logo next to the company name repeats it, while a sponsor's logo may be the only place the sponsor is named (ACT rule e88epe, failed example 1). It asks: "The file name … suggests this image is a logo. It has alt="" and no text beside it names the brand. Does the logo tell people something they need, such as who runs, sponsors or certifies this page?"

For a hidden image that is the only content of the main region, [Understanding 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) says decoration is an image that "provides no information"; a lone image with nothing else on the page almost always provides some, but code can't see what. It asks: "This 240 × 160 px image is the only content of the main region, and alt="" hides it from screen readers. Does the image show information people need, such as text, a chart or what the page is about?"

## Evidence

`evidence.data` has the `reason` (`hidden-with-alt`, `empty-alt-with-title`, `empty-alt-with-description` or `empty-alt-logo`), how the image is hidden (`hiddenBy`: `aria-hidden`, `role` or `empty-alt`) and the words the author wrote (`text`). For a logo it has what says it is a logo (`logoBy`: `file-name` or `class`) and that file name or class (`logo`) instead of `text`. For an image that is the only content (`reason`: `hidden-lone-image`) it has where it is alone (`alone`: `main` or `page`), its size (`width`, `height`) and its file name (`file`).

## How to fix

If the image carries information, expose it: remove `aria-hidden="true"` and the presentational role, and put the words in the `alt` attribute, not only in `title` or a hidden description.

```html
<!-- Before -->
<img src="map.png" alt="" title="Map: the shop is next to the station" />
<!-- After -->
<img src="map.png" alt="Map: the shop is next to the station" />
```

A logo that tells people who made, sponsors or certifies something gets the name as its alt text:

```html
<!-- Before -->
<img src="fernway-logo.svg" alt="" />
<!-- After -->
<img src="fernway-logo.svg" alt="Fernway Trust" />
```

A logo right beside the same name in text can keep `alt=""`, so screen reader users hear the name once.

An image that is the only content of the main region gets alt text that says what it shows:

```html
<!-- Before -->
<img src="visitors-chart.svg" alt="" />
<!-- After -->
<img
  src="visitors-chart.svg"
  alt="Bar chart: visitors rose each month, from 1,200 in March to 3,400 in May"
/>
```

If the image is decoration, make the markup agree: keep `alt=""` and remove the `title` and `aria-describedby`.

```html
<img src="divider.svg" alt="" />
```

## Examples

- Barrier: [`fixtures/site/at/image-hidden-informative.html`](../../../fixtures/site/at/image-hidden-informative.html)
- Correct pattern: [`fixtures/site/at/image-hidden-informative-ok.html`](../../../fixtures/site/at/image-hidden-informative-ok.html)
- Barrier (logos): [`fixtures/site/at/image-logo-decorative.html`](../../../fixtures/site/at/image-logo-decorative.html)
- Correct pattern (logos): [`fixtures/site/at/image-logo-decorative-ok.html`](../../../fixtures/site/at/image-logo-decorative-ok.html)
- Barrier (the only content of the main region): [`fixtures/site/at/image-lone-decorative.html`](../../../fixtures/site/at/image-lone-decorative.html)
- Correct pattern (decoration with text around it): [`fixtures/site/at/image-lone-decorative-ok.html`](../../../fixtures/site/at/image-lone-decorative-ok.html)
