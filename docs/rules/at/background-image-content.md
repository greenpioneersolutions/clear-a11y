---
id: at/background-image-content
title: Background image that may carry information
engine: engine-at
wcag: [1.1.1]
tier: needs-review
---

# Background image that may carry information

**Rule:** `at/background-image-content` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Information given only by a CSS background image. CSS images have no text alternative, so this is W3C failure [F3](https://www.w3.org/WAI/WCAG22/Techniques/failures/F3) when the picture means something. Two cases are reported:

- **Only content.** An element at least 24 × 24 pixels whose only content is a background image: no text and no accessible name.

  ```html
  <h2>This week's route</h2>
  <div class="route"></div>
  <style>
    .route {
      width: 320px;
      height: 180px;
      background: url(route-map.png);
    }
  </style>
  ```

- **Icon beside text.** Text with a single, non-repeating background image of 16 to 64 pixels beside it, whose file name says it means something (`important.png`, `icon-warning.svg`, `new.png`, `external.svg`, `pdf.svg`, `lock.svg` and similar), when the text doesn't already say it:

  ```html
  <p class="important">The river path has no lights after 6pm in winter.</p>
  <style>
    .important {
      padding-left: 40px;
      background: url(important.png) no-repeat left center;
    }
  </style>
  ```

The rule skips links, buttons, form fields and other controls, list items, `role="img"` and `role="none"`/`role="presentation"`, hidden elements and anything in `aria-hidden="true"` or `inert`. With text present, repeating patterns and images sized with `cover`, `contain` or percentages are taken as decoration, and so is an icon whose file name says nothing (`headline_middle.png`): nothing in code tells a heading ornament from a warning sign except the name. A background used on many elements is reported once, listing them. At most 5 findings per page.

## Who it affects

- Screen reader users don't hear that a message is a warning, or what a picture shows.
- People whose browser drops background images miss it too: Windows high contrast mode, reader modes and user style sheets often remove them.

## Tier

`needs-review`. Most background images are decoration, which [Understanding 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) lets stay in CSS. Whether this one carries information is a judgment call. It asks: "This element's only content is a CSS background image. Does the image show information people need, rather than decoration?" or "Does the icon beside … add meaning the text doesn't say (a warning, a status, a category)?"

## Evidence

`evidence.data` has the `kind` (`only-content` or `icon-beside-text`), the image URL (`image`), the rendered tile size when known (`imageSize`, for example `24x24`) and the selectors of the elements that use it (`elements`, up to 10).

## How to fix

Put information in the HTML: an `<img>` with alt text, or the words themselves, visually hidden if the design needs it.

```html
<!-- Only content: a real image with alt text -->
<img src="route-map.png" alt="Route: 8 km loop from the boathouse along the river and back" />

<!-- Icon beside text: say it in words -->
<p class="important"><strong>Warning:</strong> the river path has no lights after 6pm in winter.</p>
<!-- or keep the design and add hidden words -->
<p class="important">
  <span class="visually-hidden">Warning: </span>The river path has no lights after 6pm in winter.
</p>
```

A purely decorative background image can stay in CSS.

## Examples

- Barrier: [`fixtures/site/at/background-image-content.html`](../../../fixtures/site/at/background-image-content.html)
- Correct pattern: [`fixtures/site/at/background-image-content-ok.html`](../../../fixtures/site/at/background-image-content-ok.html)
