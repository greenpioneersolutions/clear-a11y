---
id: static/frame-name-mismatch
title: Frame name that names something else
engine: engine-static
wcag: [4.1.2]
tier: needs-review
---

# Frame name that names something else

**Rule:** `static/frame-name-mismatch` · **WCAG:** 4.1.2 · **Tier:** `needs-review` · **Engine:** `engine-static`

## What it catches

A frame (`<iframe>` or `<frame>`) whose accessible name, from `title`, `aria-label` or `aria-labelledby`, shares no word with the page loaded in it. A typical case: a frame copied from another page keeps its old title, so a map is called "Newsletter sign-up", or a demo page is called "Facebook".

The static engine lists the frames on the page (in open shadow roots and in same-origin frames too) and opens the ones it can read: same origin and loaded. For each one it compares the words of the frame's name with the framed page's:

- document title,
- first `<h1>`, or its first heading of any level when it has no `<h1>`,
- the start of its text.

A word of the name matches when it appears whole, as a plural ("map" and "maps"), as the start of a longer word ("contributor" and "contributors"), or anywhere in that text for words of three letters or more, so names in languages written without spaces still match. Short words ("of", "at", "us"), words that say nothing about the content ("frame", "embedded", "content", "page") and numbers are left out. When no word of the name matches, the engine asks a person.

**What it leaves alone.**

- Frames on another origin, or not loaded yet: the engine can't read what is in them.
- Framed pages with neither a title nor a heading: there is nothing to compare the name with.
- Frames with no name, which axe-core's [`frame-title`](frame-title.md) reports.
- Frames that share their name with another frame on the page. Whether one name can stand for several frames is the question of [`static/frame-same-name-different-content`](frame-same-name-different-content.md) and axe-core's [`frame-title-unique`](frame-title-unique.md), so one name gets one question.
- Hidden frames, and frames hidden from assistive technology.

At most five frames are asked about per page.

## Who it affects

Screen reader users move between frames by name, or pick one from a list of the page's frames. A frame named "Facebook" that holds a demo page sends them into the wrong frame, or makes them skip the one they need. Voice control users who say a frame's name to move into it are misled the same way.

## Tier

`needs-review`: the name and the framed page may use different words for the same thing ("Directions" for a page titled "Map: our shop"), so a person decides. [Understanding 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) needs the name to identify the frame, and technique [H64](https://www.w3.org/WAI/WCAG22/Techniques/html/H64) says the frame's `title` should describe its content.

The question names the framed page's title and heading, so the answer usually takes a glance.

## How to fix

Name the frame after what it holds, using words from the framed page's own title or heading. When you reuse a frame on another page, check that its `title` changed too.

```html
<!-- Before: the title was copied from a newsletter frame -->
<iframe src="shop-map.html" title="Newsletter sign-up"></iframe>
<!-- After -->
<iframe src="shop-map.html" title="Map of our shop at 12 Market Street"></iframe>
```

## Examples

- Barrier: [`fixtures/site/static/frame-name-mismatch.html`](../../../fixtures/site/static/frame-name-mismatch.html) (a map of the shop titled "Newsletter sign-up")
- Correct pattern: [`fixtures/site/static/frame-name-mismatch-ok.html`](../../../fixtures/site/static/frame-name-mismatch-ok.html) (two maps named with words from their own pages)
