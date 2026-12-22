---
id: static/meta-viewport-zoom-blocked
title: Meta viewport blocks zoom
engine: engine-static
wcag: [1.4.4]
tier: violation
---

# Meta viewport blocks zoom

**Rule:** `static/meta-viewport-zoom-blocked` · **WCAG:** 1.4.4 · **Tier:** `violation` · **Engine:** `engine-static`

## What it catches

A `<meta name="viewport">` tag that stops people zooming in on a phone or tablet, written with a value that axe-core's [`meta-viewport`](meta-viewport.md) rule doesn't read. axe reports `user-scalable=no`, `user-scalable` numbers between -1 and 1, and `maximum-scale` numbers below 2. It lets everything else through, but browsers don't:

| Value                                                                                                       | What browsers do                        | axe `meta-viewport` | This rule   |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------- | ----------- |
| `user-scalable=no`, `user-scalable=0.5`                                                                     | Zoom off                                | reports it          | leaves it   |
| `user-scalable=invalid`, `user-scalable=false`                                                              | Zoom off: unknown values count as "no"  | misses it           | `violation` |
| `maximum-scale=1.5`, `maximum-scale=yes`                                                                    | Zoom limited to 150% / 100%             | reports it          | leaves it   |
| `maximum-scale=no`, `maximum-scale=invalid`                                                                 | Zoom limited: unknown values count as 0 | misses it           | `violation` |
| `user-scalable=yes`, `user-scalable=5`, `maximum-scale=2`, `maximum-scale=device-width`, `maximum-scale=-1` | Zoom allowed                            | no finding          | no finding  |

The values are read the way [W3C ACT rule b4f0c3 "Meta viewport allows for zoom"](https://www.w3.org/WAI/standards-guidelines/act/rules/b4f0c3/proposed/) and Chromium read them: a number is read from the start of the value ("1.5x" is 1.5), `yes`, `no`, `device-width` and `device-height` are keywords, and anything else is unknown. Pairs may be separated by commas, semicolons or spaces, and a later key wins. Empty values are ignored. When axe already reported a tag, this rule stays quiet, so one tag gives one finding.

It's a `violation`: the check reads the attribute and nothing else, so it is deterministic. Some browsers (Safari on iOS since version 10) let people zoom anyway, but Chrome on Android honours the tag.

## Who it affects

People with low vision who pinch to zoom on phones and tablets. With zoom off, or limited to less than 200%, they can't make the text big enough to read, and may not be able to use the page at all.

## How to fix

Don't set `user-scalable` or `maximum-scale`. This is all a responsive page needs:

```html
<meta name="viewport" content="width=device-width, initial-scale=1" />
```

If a design really needs a maximum scale, use at least 2, and preferably 5 or more:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5" />
```

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA): text can be resized up to 200% without assistive technology and without losing content or functionality. Disabling zoom in the viewport is a common failure of it, and it also gets in the way of [SC 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).

## Examples

- Barrier: [`fixtures/site/static/meta-viewport-zoom-blocked.html`](../../../fixtures/site/static/meta-viewport-zoom-blocked.html) (`user-scalable=false`)
- Correct pattern: [`fixtures/site/static/meta-viewport-zoom-blocked-ok.html`](../../../fixtures/site/static/meta-viewport-zoom-blocked-ok.html) (`user-scalable=yes, maximum-scale=5`)
