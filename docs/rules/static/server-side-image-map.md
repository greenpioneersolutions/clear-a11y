---
axe: server-side-image-map
title: Server-side image map
wcag: [2.1.1]
---

# Server-side image map

**Rule:** `static/server-side-image-map` · **WCAG:** 2.1.1 · **Tier:** always `needs-review` (axe asks a person about every one) · **Engine:** `engine-static` (axe-core rule `server-side-image-map`)

## What it catches

An image with the `ismap` attribute: a server-side image map. The image sits inside a link, and when someone clicks it, the browser adds the click's position to the link's address (`/centre/map?112,40`). The server then decides where to go from that point. Every `<img ismap>` is reported.

axe never reports this rule as a `violation`: it asks a person, because the page may also offer the same destinations as ordinary links elsewhere, which keyboard users can reach. Check whether every area of the map has such a link.

## Who it affects

Keyboard users can only follow the link as a whole. With no mouse there is no point to send, so they can't choose the pool, the gym or the café. Screen reader users hear one link and get no list of the areas, and voice control users have nothing to name.

## How to fix

Use a client-side image map instead: `usemap` on the image, and a `<map>` with one `<area>` per region, each with an `href` and `alt` text. Each area is a link that keyboard and screen reader users can reach. Or show plain links next to the image, or place real links over it. The server code that read the click position can then go.

```html
<!-- Before: the server picks the page from where the mouse clicked -->
<a href="/centre/map">
  <img src="centre.svg" alt="Leisure centre: swimming pool, gym and café" ismap />
</a>

<!-- After: each area is its own link with a name -->
<img src="centre.svg" alt="Leisure centre: swimming pool, gym and café" usemap="#centre-map" />
<map name="centre-map">
  <area shape="rect" coords="10,10,110,150" href="/centre/pool" alt="Swimming pool" />
  …
</map>
```

**React:** write `useMap` instead of `usemap`; `<map>` and `<area>` work as in HTML, and each area needs `alt`. **Vue:** the same as HTML.

## Correct pattern

A leisure centre map as a client-side image map, one named area per part of the centre. The areas' `alt` text is checked by [`area-alt`](area-alt.md).

```html
<img
  src="/_assets/image-set/leisure-centre-areas.svg"
  alt="Leisure centre: swimming pool, gym and café"
  width="240"
  height="160"
  usemap="#centre-map"
/>
<map name="centre-map">
  <area shape="rect" coords="10,10,110,150" href="/centre/pool" alt="Swimming pool" />
  <area shape="rect" coords="130,10,230,70" href="/centre/gym" alt="Gym" />
  <area shape="rect" coords="130,90,230,150" href="/centre/cafe" alt="Café" />
</map>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/centre --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/server-side-image-map` no longer fires on that image. Then press Tab through the map to check you can reach every area.

## Examples

- Barrier: [`fixtures/site/static/image-map-server-side.html`](../../../fixtures/site/static/image-map-server-side.html) (a leisure centre map as `<img ismap>` in a link)
- Correct pattern: [`fixtures/site/static/server-side-image-map-ok.html`](../../../fixtures/site/static/server-side-image-map-ok.html) (the code above)

## Further reading

- [axe-core rule `server-side-image-map` on Deque University](https://dequeuniversity.com/rules/axe/4.14/server-side-image-map)
- [Understanding SC 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) (W3C)
- [Image maps](https://www.w3.org/WAI/tutorials/images/imagemap/) in the W3C images tutorial
