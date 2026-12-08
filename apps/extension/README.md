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
