---
axe: area-alt
title: Image map area without a text alternative
wcag: [2.4.4, 4.1.2]
---

# Image map area without a text alternative

**Rule:** `static/area-alt` · **WCAG:** 2.4.4, 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `area-alt`)

## What it catches

A clickable region of an image map with no name. An image map is an `<img usemap="#…">` with a `<map>` of `<area>` elements, each one a link over part of the picture. An `<area>` with an `href` is a link, and the picture behind it isn't text, so the link's name has to come from the `<area>` itself. axe accepts a name from any of these:

- `alt`, with words in it;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual causes are image maps made with an online generator or an old design tool that writes `shape`, `coords` and `href` but no `alt`, and areas added to an existing map later without one.

Every `<area href>` inside a `<map>` is checked, even when the map isn't drawn on screen. An `<area>` without `href` isn't a link, and isn't checked.

axe only checks that a name is there. Whether the name says where the link goes ("Swimming pool", not "Area 1") is for a person to judge.

## Who it affects

People who use a screen reader, who reach each area as a link. With no name, the screen reader reads the link's address, or just "link", so they can't tell the areas apart or where each one goes. Voice control users can't say the link's name to follow it. People who browse a list of the page's links get one empty entry for each unnamed area.

## How to fix

Give every `<area>` an `alt` that says where the link goes, as you would write the text of a link.

```html
<!-- Before: the café area has no alt -->
<area shape="rect" coords="130,90,230,150" href="/centre/cafe" />

<!-- After -->
<area shape="rect" coords="130,90,230,150" href="/centre/cafe" alt="Café" />
```

Also:

- **The image needs its own `alt`** too, which describes the picture as a whole. axe's [`image-alt`](image-alt.md) checks it.
- **Offer the same links as text** near the picture, or instead of the map. Image maps don't resize with the image, so they often break on small screens, and a plain list of links works for everyone.
- **Areas used only for a tooltip** (no `href`) aren't links. Put that information in text on the page instead.

**React:** JSX writes the attributes the same way (`alt`, `shape`, `coords`, `href`), and `useMap` for the image's `usemap`. **Vue:** the same as HTML.

## Correct pattern

A plan of a leisure centre where each area of the picture links to that part of the centre and has an `alt` that names it.

```html
<img
  src="/_assets/image-set/leisure-centre-areas.svg"
  alt="Leisure centre: swimming pool, gym and café"
  width="240"
  height="160"
  usemap="#centre-areas"
/>
<map name="centre-areas">
  <area shape="rect" coords="10,10,110,150" href="/centre/pool" alt="Swimming pool" />
  <area shape="rect" coords="130,10,230,70" href="/centre/gym" alt="Gym" />
  <area shape="rect" coords="130,90,230,150" href="/centre/cafe" alt="Café" />
</map>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/visit --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/area-alt` no longer fires on that area.

## Examples

- Barrier: [`fixtures/site/static/area-no-alt.html`](../../../fixtures/site/static/area-no-alt.html) (an image map whose café area has no `alt`)
- Correct pattern: [`fixtures/site/static/area-alt-ok.html`](../../../fixtures/site/static/area-alt-ok.html) (the code above)

## Further reading

- [axe-core rule `area-alt` on Deque University](https://dequeuniversity.com/rules/axe/4.14/area-alt)
- [Understanding SC 2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html) (W3C)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [W3C ACT rule c487ae: Link has non-empty accessible name](https://www.w3.org/WAI/standards-guidelines/act/rules/c487ae/)
- [W3C technique H24: Providing text alternatives for the area elements of image maps](https://www.w3.org/WAI/WCAG22/Techniques/html/H24)
