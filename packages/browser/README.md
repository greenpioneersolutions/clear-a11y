# @clear-a11y/browser

Browser layer for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): Playwright sessions, viewports, auth storage state, CDP access, the **engine contract** (`Engine`, `PageContext`, `StateMeta`), the shared `selectorFor` helper, evidence screenshots and a localhost-only static server.

```sh
pnpm add @clear-a11y/browser
```

```ts
import { launchBrowser, gotoAndSettle, createPageContext, VIEWPORTS } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';

const session = await launchBrowser();
const { page, close } = await session.newPage(VIEWPORTS.desktop);
await gotoAndSettle(page, 'http://localhost:3000/');
const ctx = createPageContext({
  page,
  url: page.url(),
  viewport: VIEWPORTS.desktop,
  config: resolveConfig(),
});
// engine.run(ctx) -> Finding[]
await close();
await session.close();
```

Engines implement `{ name, mutatesPage?, run(ctx) }`. Set `mutatesPage: false` for read-only engines so the runner can share one page load between them. Engines can share **observations** (for now, live region announcements with the control that triggered them): a producer calls `ctx.recordObservation?.(o)`, and an engine that sets `readsObservations: true` reads `ctx.observations?.()`. The runner runs readers last in each state ([ADR 0018](../../docs/adr/0018-engine-observations.md)).

`ensureHelpers(page)` installs `window.__clearA11y` for code that runs in the page: `selector(el)` (the same selector `selectorFor` returns: `#id` when unique, otherwise a short CSS path), `deepSelector(el)` (unique across open shadow roots: the host's selector, then `>>>` and the path inside each shadow root), `query(selector)` (the element either one names, or null; it never throws), `deepActive()` (the focused element through open shadow roots), `inUserAgentShadow(el)` (true for the parts the browser draws inside a native control, such as a date input's fields and picker button, which engines reach over CDP but the page can't change), `isVisible`, `isFocusable`, `rect` and `snippet`. `captureElement` accepts both kinds of selector.

`findHoverTriggers(page, { max, sources, events })` lists the elements that show hidden content on hover or focus: stylesheet rules that reveal something under `:hover` or a focus pseudo-class (when that something is hidden now), navigation list items with a hidden nested list of links, `aria-describedby` pointing at hidden content, and tooltip data attributes. It only reads the page; callers hover and diff. Engines share it so trigger discovery is written once ([decision](../../docs/decisions/2026-12-19-shared-hover-trigger-discovery.md)).

## Egress guard (for servers)

When a scan runs on behalf of someone else, launch the browser behind the egress guard. Every request (each redirect hop, image, frame, script, fetch and WebSocket) then goes through a local proxy that allows only listed origins or public addresses and connects to the address it checked:

```ts
import { launchBrowser, parseAllowlist } from '@clear-a11y/browser';

const session = await launchBrowser({
  egress: {
    allowlist: parseAllowlist('https://staging.example.com'),
    onBlock: (b) => console.warn(`blocked ${b.target}: ${b.reason}`),
  },
});
```

`vetTarget`/`checkTarget` apply the same rules to a URL before you navigate, and `decideEgress` is the per-request decision. Local tools scanning what the user typed don't need the guard.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (engine contract, configuration)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/browser
