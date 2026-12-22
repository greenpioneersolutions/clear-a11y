---
id: static/frame-same-name-different-content
title: Frames with one name and different content
engine: engine-static
wcag: [4.1.2]
tier: likely
---

# Frames with one name and different content

**Rule:** `static/frame-same-name-different-content` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-static`

## What it catches

Two or more frames (`<iframe>` or `<frame>`) with the same accessible name that load different pages. This is the failure in W3C ACT rule [4b1c6c, "Iframe elements with identical accessible names have equivalent purpose"](https://www.w3.org/WAI/standards-guidelines/act/rules/4b1c6c/proposed/).

The static engine lists every frame on the page, in open shadow roots and in same-origin frames, and reads its name the way browsers do: `aria-labelledby`, then `aria-label`, then `title`. For frames that share a name, it opens the documents it can read and compares them:

| What the frames load                                                        | Result                                                                                      |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The same address or `srcdoc`, or pages with the same document title or text | Same content: the shared name is fine. axe-core's `frame-title-unique` question is dropped. |
| Pages with different titles and text                                        | One `likely` finding on the first frame of the group, listing every frame.                  |
| A page from another origin, or one that hasn't loaded                       | Can't tell: axe-core's question stays (`needs-review`).                                     |

A name that reads as an advertising slot ("Advertising", "Sponsored") gets more room, because different adverts under one name can have the same purpose, as ACT allows (Passed Example 8). When every frame's page says it is an advert too (its document title, first heading or the start of its text reads "Advertisement", "Sponsored" and so on), the frames share a purpose: the shared name is fine and axe-core's question is dropped. Otherwise the group is asked about (`needs-review`) instead of reported.

axe-core's [`frame-title-unique`](frame-title-unique.md) compares only `title` attributes and always asks. When this rule reports frames that axe also asked about, axe's questions are folded into this finding (`evidence.data.alsoReportedBy`, as in [ADR 0005](../../adr/0005-overlapping-rules.md)), so one barrier gives one finding. Hidden frames, and frames hidden from assistive technology, aren't compared.

## Who it affects

Screen reader users move between frames by name or pick one from a list of frames. With two frames called "Store map", they have to go into each one to find out which shows the shop and which the pickup point. Voice control users who say a frame's name can't pick between them either.

## Tier

`likely`: the engine read both documents and they differ, but "same purpose" is a judgement in a few cases (two adverts, two views of one thing). [Understanding 4.1.2](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) needs the name to identify the frame.

## How to fix

Give each frame a name that says what is in it, and make the names differ when the content differs:

```html
<iframe src="shop-map.html" title="Map of our shop at 12 Market Street"></iframe>
<iframe src="pickup-map.html" title="Map of the pickup point at 4 Dock Road"></iframe>
```

Frames that show the same page may share a name.

## Examples

- Barrier: [`fixtures/site/static/frame-same-name-different-content.html`](../../../fixtures/site/static/frame-same-name-different-content.html) (two different maps, both `aria-label="Store map"`) and [`fixtures/site/static/frame-title-duplicate.html`](../../../fixtures/site/static/frame-title-duplicate.html) (both titled "Map")
- Correct pattern: [`fixtures/site/static/frame-same-name-different-content-ok.html`](../../../fixtures/site/static/frame-same-name-different-content-ok.html) (the same map twice under one name), [`fixtures/site/static/frame-same-name-advert-ok.html`](../../../fixtures/site/static/frame-same-name-advert-ok.html) (two different adverts in slots both named "Advertisement") and [`fixtures/site/static/frame-title-unique-ok.html`](../../../fixtures/site/static/frame-title-unique-ok.html)
