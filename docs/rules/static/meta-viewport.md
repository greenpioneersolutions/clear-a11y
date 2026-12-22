---
axe: meta-viewport
title: Viewport tag that turns off or limits zoom
wcag: [1.4.4]
---

# Viewport tag that turns off or limits zoom

**Rule:** `static/meta-viewport` · **WCAG:** 1.4.4 · **Tier:** `violation` (axe is always sure for this rule) · **Engine:** `engine-static` (axe-core rule `meta-viewport`)

## What it catches

A `<meta name="viewport">` tag that stops people zooming in on a phone or tablet. axe reports a tag whose `content` has:

- `user-scalable=no`, or a `user-scalable` number between -1 and 1 (such as `0`), which turns pinch zoom off;
- a `maximum-scale` under 2 (such as `maximum-scale=1` or `maximum-scale=1.5`), which stops zoom before the text reaches twice its size.

The usual causes are a viewport tag copied from an old mobile template or a web-app starter kit, a fix for iOS zooming into form fields when they get focus (which `maximum-scale=1` was often used for), and a map, game or carousel that turned zoom off for the whole page to handle pinch gestures itself.

Browsers also turn zoom off or limit it for some values that axe doesn't read as blocking, such as `user-scalable=false` or `maximum-scale=no`. Clear A11Y's own [`static/meta-viewport-zoom-blocked`](meta-viewport-zoom-blocked.md) reports those, and only those, so one tag gives one finding.

Zoom on desktop browsers (Ctrl and +) ignores the viewport tag, so this rule is about touch screens. Some browsers, such as Safari on iOS since version 10, let people zoom anyway, but Chrome on Android and other browsers follow the tag.

## Who it affects

People with low vision who pinch to zoom on phones and tablets, and anyone who needs a closer look at small print, a photo or a map. With zoom off, or capped below 200%, they can't make the text big enough to read, and may not be able to use the page at all.

## How to fix

Remove `user-scalable` and `maximum-scale` from the tag. A responsive page needs nothing more than this:

```html
<!-- Before -->
<meta
  name="viewport"
  content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"
/>

<!-- After -->
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

Also:

- **iOS zooms into form fields** whose text is smaller than 16px when they get focus. Fix that with a font size of at least 16px (`1rem`) on inputs, selects and text areas, not by turning zoom off.
- **A map, drawing canvas or game** that needs pinch gestures can handle them on its own element with `touch-action: none` in CSS, leaving the rest of the page zoomable.
- **If you must keep `maximum-scale`,** make it at least 2; 5 or more is better.

**Frameworks:** the tag usually lives in one place: `index.html` for Vite and Create React App, `app/layout.tsx` (the `viewport` export) or `pages/_document.tsx` for Next.js, `nuxt.config` (`app.head`) for Nuxt. In the Next.js `viewport` export, leave out `maximumScale` and `userScalable`.

## Correct pattern

A viewport tag that sets the page width and starting zoom, and leaves zooming to the reader.

```html
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/ --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when neither `static/meta-viewport` nor `static/meta-viewport-zoom-blocked` fires on the page. On a phone, check that you can pinch the text to at least twice its size.

## Examples

- Barrier: [`fixtures/site/static/meta-viewport-user-scalable-no.html`](../../../fixtures/site/static/meta-viewport-user-scalable-no.html) (`user-scalable=no`)
- Barrier: [`fixtures/site/static/meta-viewport-maximum-scale.html`](../../../fixtures/site/static/meta-viewport-maximum-scale.html) (`maximum-scale=1`)
- Correct pattern: [`fixtures/site/static/meta-viewport-ok.html`](../../../fixtures/site/static/meta-viewport-ok.html) (the code above)

## Further reading

- [axe-core rule `meta-viewport` on Deque University](https://dequeuniversity.com/rules/axe/4.14/meta-viewport)
- [Understanding SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (W3C)
- [W3C ACT rule b4f0c3: Meta viewport allows for zoom](https://www.w3.org/WAI/standards-guidelines/act/rules/b4f0c3/)
