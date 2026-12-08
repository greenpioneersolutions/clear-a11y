# Clear A11Y Chrome extension

A Manifest V3 side panel that audits the tab you are looking at: signed in, in any state. It is a thin shell. Detection lives in `packages/`.

Two modes:

- **Solo** runs the static engine in the page. No setup, nothing leaves your machine.
- **Local** pairs with the `@clear-a11y/bridge` process on `127.0.0.1` (default port 7341) to run the interactive engines against the tab you started the scan on.

## Build and load

```
pnpm nx run extension:build
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `apps/extension/dist`.

## Pinned extension ID

`manifest.json` carries a public `key`, so the unpacked extension always has the same ID. The bridge allows that ID by default (`PINNED_EXTENSION_ID` in `@clear-a11y/bridge`). Print it with:

```
node apps/extension/scripts/extension-id.mjs
```

The matching private key was discarded and is not needed to load the extension unpacked.

## Permissions

`debugger` is a required permission so Local mode works without a prompt. The debugger attaches only to the tab you start a scan on, only for that scan. See ADR 0027.

## Tests

```
pnpm nx run extension:test               # unit tests
pnpm nx run extension:test-integration   # the built extension in Playwright Chromium
```

The side panel must pass Clear A11Y itself (AGENTS.md principle 7). Two integration tests scan it:

- `test/dogfood.integration.test.ts` loads the real extension and scans the real panel. Reloading the panel loses its state, so this test runs only the engines that don't reload (static and voice).
- `test/panel-dogfood.integration.test.ts` serves the built panel as a web page, with a stand-in service worker (`test/support/panel-worker.ts`) that replays real scan data for each state (empty, pairing error, results, finding details) on every load. It scans each state with every engine and also checks that the panel fits 320 and 160 CSS px (a 320px panel at 200% zoom) without scrolling sideways. `.github/workflows/dogfood.yml` runs it on every pull request: `pnpm nx run extension:test-integration -- panel-dogfood`.

## Icons

`public/icons/*.png` come from `node scripts/icons.mjs` (run once, PNGs committed).

## Install and use

Users: see the [Chrome extension guide](../../docs/extension.md) for Solo and Local modes, pairing, privacy and troubleshooting.

Minimal Local setup, after loading the unpacked extension, from the root of your clone:

```sh
pnpm nx run cli:build
node apps/cli/dist/main.js connect
```

In the side panel's **Engine** section, choose **Connect**, then type the code it prints into **Pairing code from your terminal** and choose **Pair**. Then choose **Scan this page**; the first scan of a site asks for access to that site. The security model is in [ADR 0027](../../docs/adr/0027-chrome-extension.md).
