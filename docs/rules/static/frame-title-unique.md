---
axe: frame-title-unique
title: Frames that share a title
wcag: [4.1.2]
---

# Frames that share a title

**Rule:** `static/frame-title-unique` · **WCAG:** 4.1.2 · **Tier:** `needs-review` (axe can't tell whether two frames show the same thing; the static engine settles the frames it can read) · **Engine:** `engine-static` (axe-core rule `frame-title-unique`)

## What it catches

Two or more `<iframe>` or `<frame>` elements on a page with the same `title`. The title is the frame's name: it's what a screen reader says when it reaches the frame, and what appears in its list of frames. When two frames share a name, that name doesn't tell people which is which.

Common causes are a component that embeds every map, video or form with the same fixed title ("Map", "YouTube video player", "Embedded content"), and third-party widgets that set their own generic title.

axe compares titles after trimming spaces and ignoring case, so `"Map"` and `"map "` count as the same. Frames with no title, or that are hidden, aren't compared; a missing title is [`frame-title`](frame-title.md)'s job.

The same title isn't always wrong. Two frames that show the same content can share a name. axe can't tell, so it asks a person (`needs-review`) and never reports a `violation`. The static engine then opens the frames it can read (same origin, loaded) and settles the question itself:

- Same address, or pages with the same document title or text: the question is dropped.
- Different pages: the question becomes one [`frame-same-name-different-content`](frame-same-name-different-content.md) finding (`likely`) for the whole group, which also covers frames named by `aria-label` or `aria-labelledby` that axe doesn't compare.

Only frames it can't read (another origin, not loaded) keep the question. Answer "no" when the frames really do show different things.

## Who it affects

Screen reader users, who often move between frames by name or pick one from a list. With two frames called "Map", they have to enter each one to find out whether it shows the shop or the pickup point. Voice control users who say a frame's name to move to it can't pick between them either.

## How to fix

Give each frame a title that says what is in it, and make titles differ when the content differs. If your component sets the title, pass it in from where the component is used.

```html
<!-- Before -->
<iframe src="shop-map.html" title="Map"></iframe>
<iframe src="pickup-map.html" title="Map"></iframe>

<!-- After -->
<iframe src="shop-map.html" title="Map of our shop at 12 Market Street"></iframe>
<iframe src="pickup-map.html" title="Map of the pickup point at 4 Dock Road"></iframe>
```

For embedded videos, use the video's own title ("Video: How to fit your rain jacket"), not the player's default.

**React:** the attribute is `title` in JSX too. Make it a required prop on your `Map` or `VideoEmbed` component so every use has to name its frame. **Vue:** the same, with `:title="..."`.

## Correct pattern

Two maps in iframes, each with a title that names the place it shows.

```html
<h2>Find us</h2>
<iframe
  src="shop-map.html"
  title="Map of our shop at 12 Market Street"
  width="280"
  height="180"
></iframe>
<iframe
  src="pickup-map.html"
  title="Map of the pickup point at 4 Dock Road"
  width="280"
  height="180"
></iframe>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/find-us --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/frame-title-unique` (or `static/frame-same-name-different-content`) no longer fires on those frames. If the frames really do show the same thing, answer the review question "no" instead of renaming them.

## Examples

- Barrier: [`fixtures/site/static/frame-title-duplicate.html`](../../../fixtures/site/static/frame-title-duplicate.html) (two different maps, both titled "Map"; both frames load, so the engine reports it as `static/frame-same-name-different-content`)
- Correct pattern: [`fixtures/site/static/frame-title-unique-ok.html`](../../../fixtures/site/static/frame-title-unique-ok.html) (the code above)

## Further reading

- [axe-core rule `frame-title-unique` on Deque University](https://dequeuniversity.com/rules/axe/4.14/frame-title-unique)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [H64: Using the title attribute of the iframe element](https://www.w3.org/WAI/WCAG22/Techniques/html/H64) (W3C)
- [ACT rule: Iframe elements with identical accessible names have equivalent purpose](https://www.w3.org/WAI/standards-guidelines/act/rules/4b1c6c/proposed/) (W3C)
- Related Clear A11Y rules: [`frame-title`](frame-title.md), [`frame-same-name-different-content`](frame-same-name-different-content.md)
