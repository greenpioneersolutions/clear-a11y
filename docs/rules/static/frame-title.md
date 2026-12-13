---
axe: frame-title
title: Frame without a title
wcag: [4.1.2]
---

# Frame without a title

**Rule:** `static/frame-title` · **WCAG:** 4.1.2 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `frame-title`)

## What it catches

An `<iframe>` (or an old-style `<frame>`) with no accessible name (the text a screen reader announces for it). A frame passes when it has a `title` attribute, which is the usual way, or an `aria-label` or an `aria-labelledby`. The name tells screen reader users what is inside the frame before they decide to go into it.

The usual causes are embed codes pasted from another service (maps, videos, booking and chat widgets, payment forms) that come without a `title`, and frames added by ad or analytics scripts.

Frames hidden from screen readers (`display: none`, the `hidden` attribute or `aria-hidden="true"`) are skipped, and so are frames with `tabindex="-1"`. Don't add `tabindex="-1"` to make the finding go away: it can stop keyboard users from reaching what's inside the frame.

axe checks that a frame has a name, not that the name is useful: `title="iframe"` passes. Make each title say what the frame holds, and give different frames different titles (axe's `frame-title-unique` reports frames that share one).

## Who it affects

Screen reader users can list the frames on a page or jump from one to the next. A frame with no name is announced as "frame", or by its web address, or by whatever title the embedded page happens to have, which is often a product name that says nothing about its purpose here. To find out what it is, they have to go into the frame and explore it.

## How to fix

Add a `title` to every `<iframe>` that says, in a few words, what is inside: "Map of our shop", "Video: how to fit a bike helmet", "Card payment form".

```html
<!-- Before -->
<iframe src="https://maps.example.com/embed?shop=12" width="320" height="200"></iframe>

<!-- After -->
<iframe
  src="https://maps.example.com/embed?shop=12"
  title="Map of our shop at 12 Market Street"
  width="320"
  height="200"
></iframe>
```

When you paste an embed code, add the `title` yourself if the service leaves it out. If a frame shows nothing to users (a tracking frame, for example), hide it with the `hidden` attribute so screen readers skip it, then check that the service still works.

**React:** `title` is the same in JSX. Embed components (video players, maps) usually take a `title` prop and pass it to the frame; check the rendered `<iframe>` in your browser's developer tools to be sure. **Vue:** nothing differs.

## Correct pattern

An embedded map with a title that says what it shows. The page inside the frame is a correct page too, with its own language, title and a visible focus style on its link.

```html
<h2>Find us</h2>
<iframe
  src="shop-map.html"
  title="Map of our shop at 12 Market Street"
  width="280"
  height="180"
></iframe>
<p>12 Market Street, next to the station. Open Monday to Saturday, 9:00 to 18:00.</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/contact --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/frame-title` no longer fires on that frame.

## Examples

- Barrier: [`fixtures/site/static/iframe-no-title.html`](../../../fixtures/site/static/iframe-no-title.html) (an embedded map with no title)
- Correct pattern: [`fixtures/site/static/frame-title-ok.html`](../../../fixtures/site/static/frame-title-ok.html) (the code above, embedding [`shop-map.html`](../../../fixtures/site/static/shop-map.html))

## Further reading

- [axe-core rule `frame-title` on Deque University](https://dequeuniversity.com/rules/axe/4.14/frame-title)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
