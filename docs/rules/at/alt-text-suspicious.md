---
id: at/alt-text-suspicious
title: Alt text is a file name, URL or placeholder
engine: engine-at
wcag: [1.1.1, 4.1.2]
tier: likely
---

# Alt text is a file name, URL or placeholder

**Rule:** `at/alt-text-suspicious` · **WCAG:** 1.1.1, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-at`

## What it catches

An image that has alt text, so rules scanners such as axe-core pass it, but whose alt text describes nothing:

- a **file name**: text ending in an image extension (`IMG_2041.jpg`, `team photo.PNG`), a camera, phone or screenshot name (`DSC_0042`, `PXL_20260512_143022`, `Screenshot 2026-05-12 at 14.30`), or an identifier joined by underscores (`hero_banner`);
- text that **repeats the image's own file name while keeping a file's shape**: `hero-banner_v2` for `hero-banner_v2.webp`, `red-wool-jacket` for `red-wool-jacket.jpg`. A file's shape means an extension, a camera prefix, underscores, a run of six or more digits, or words joined by two or more hyphens or dots with no spaces;
- a **URL**: `https://cdn.example.com/charts/size-chart-v3.png`;
- a **placeholder** on its own: `image`, `photo`, `picture`, `graphic`, `spacer`, `icon`, `logo`, `banner`, `thumbnail`, `untitled`, `alt text`, `insert alt text`, `null`, `todo` and similar, optionally with a number (`image 3`), or punctuation only (`-`, `*`, `...`);
- on an **image button** (`<input type="image">`) only: wording that says it is something to press, not what it does: `click`, `click here`, `button`, `press`.

It checks `img[alt]`, `input[type=image][alt]` and `role="img"` elements with an `aria-label`, skipping hidden ones and anything inside `aria-hidden="true"` or `inert`.

**When the image names a control.** An image button (`<input type="image">`), or an image that is the only content of a link or button with no `aria-label` or `aria-labelledby` of its own, gives that control its name. Then the finding cites 4.1.2 Name, Role, Value as well as 1.1.1: `<a href="/reviews"><img src="reviews.png" alt="IMG_2043.jpg"></a>` is a link whose name says nothing about where it goes. The finding's `evidence.data.names` says which control (`link` or `button`).

**A crop of the image.** Each finding carries a screenshot crop of the image (`evidence.screenshot`), so a reviewer can see what the alt text should say without opening the page. At most five images are cropped per page view, and none when screenshots are turned off (`output.screenshots: false`).

**What it leaves alone.** Words with spaces read as a description even when they match a well-named file: `alt="W3C logo"` on `w3c-logo.png` or `alt="Red wool jacket"` on `red-wool-jacket.jpg` is not reported, because a good file name and good alt text often say the same thing. Alt text that merely starts with "Photo of..." is a description too. "Click" and "button" on an ordinary image are left to the AI layer, since they can be part of a real description (a photo of a doorbell button).

These are the patterns code can decide. Whether a real sentence actually describes the image ("A dog" for a photo of a cat) is a judgment call: the AI layer's `ai/alt-text` judge handles it when you configure a model. Images whose text alternative is hidden or missing although the markup is valid have their own rules: [`at/image-hidden-informative`](image-hidden-informative.md), [`at/svg-no-name`](svg-no-name.md), [`at/canvas-no-alternative`](canvas-no-alternative.md), [`at/background-image-content`](background-image-content.md) and [`at/icon-font-no-name`](icon-font-no-name.md).

## Who it affects

- Screen reader users hear "D S C underscore zero zero four two dot J P G" instead of what the photo shows. On a linked image or an image button they also don't learn where the link goes or what the button does.
- Braille display users, and anyone browsing with images off, get the same meaningless text.

## Tier

`likely`: a file name or placeholder is almost never an adequate text alternative, but in rare cases the alt text is correct (an image that really is a file name in a file manager). [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) requires a text alternative that serves the equivalent purpose; failure technique [F30](https://www.w3.org/WAI/WCAG22/Techniques/failures/F30) lists file names and placeholders. When the image names a link or button, [Understanding 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) applies too: the control's name has to say what it is.

## How to fix

Describe what the image shows or does in this context. If it is purely decorative, use empty alt so screen readers skip it:

```html
<!-- Before -->
<img src="dsc_0042.jpg" alt="DSC_0042.JPG" />
<!-- After -->
<img src="dsc_0042.jpg" alt="Blue trail running shoe with a deep-lug sole, side view" />
<!-- Decorative -->
<img src="divider.svg" alt="" />
<!-- Image button: say what it does -->
<input type="image" src="search-icon.svg" alt="Search" />
```

## Examples

- Barrier: [`fixtures/site/at/alt-text-suspicious.html`](../../../fixtures/site/at/alt-text-suspicious.html) and [`fixtures/site/ai/alt-filename.html`](../../../fixtures/site/ai/alt-filename.html)
- Correct pattern: [`fixtures/site/at/alt-text-suspicious-ok.html`](../../../fixtures/site/at/alt-text-suspicious-ok.html)
