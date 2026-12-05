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
