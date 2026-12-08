# ADR 0027: Chrome extension and local bridge

- Status: Accepted
- Date: 2026-12-06

## Context

Testers audit the page they are already looking at: signed in, with the data and the state they set up by hand. A crawler or a recorded flow rarely reaches that exact state. A Chrome extension can scan "this tab, right now", which is also how commercial extensions earn their reach.

An extension cannot run most of our engines. The keyboard, state, visual and accessibility-tree layers need Playwright, and Playwright does not run inside a browser extension. Porting each engine to the extension environment would mean a second implementation of every check, with its own bugs and its own benchmark.

Constraints: apps hold no detection logic (AGENTS.md), engines never import engines, no required SaaS or secrets, nothing leaves the machine unless the user configured an AI provider, and everything we ship with a UI must pass Clear A11Y itself.

A bridge between an extension and a process on the user's computer is also a security boundary. A local process that drives a signed-in browser tab is a valuable target for a malicious web page, another local process or someone on the same network.

## Decision

### Two modes

- **Solo.** The extension injects axe-core, through `engine-static`'s in-page entry, into the active tab. Same rule ids, tiers and selectors as the CLI. No install beyond the extension. Findings export as JSON only; there is no HTML report in Solo.
- **Local.** The extension pairs with `clear-a11y connect` (`@clear-a11y/bridge`, a process on the user's computer). The bridge runs every engine on the tab the user started the scan on and sends findings back to the side panel.

The extension (`apps/extension`) is a thin shell: a Preact side panel, a service worker that owns the bridge socket and the `chrome.debugger` relay, and two on-demand scripts (Solo scan, highlight and focus-path overlay). Detection stays in `packages/`.

### The relay: connectOverCDP, not ported engines

The bridge starts a loopback relay. Playwright connects to it with `connectOverCDP`. The relay answers the browser-level handshake itself and forwards the tab's commands to the extension, which sends them to `chrome.debugger`. To the engines this looks like an ordinary Playwright page, so they run unchanged and the benchmark measures the same code.

The relay refuses `Browser.close` (it answers success and does nothing), `Target.createTarget` and `Page.close` on the user's tab.

Which engines run where:

- **In place, on the real tab:** read-only engines (`static`, `voice`, and `ai` when a provider is configured).
- **In a separate headless browser:** interactive engines (`keyboard`, `states`, `visual`, `at`, `widgets`, `personas`). The bridge launches the browser with a copy of the tab's cookies and localStorage for that origin, written to a temporary file (mode 0600) that is deleted after the scan. If the bridge crashes first, the next bridge start deletes it: the temp directory is named after the bridge's process id, and is removed once that process is gone (only directories owned by the user, never through a symlink). This only happens after a per-site opt-in. The user's tab is never clicked, resized or tabbed through.

### Security model

These seven rules are the contract. A change to any of them needs a new ADR.

1. Binds loopback only. A non-loopback host is refused unless `CLEAR_A11Y_CONTAINER=1` (set only in the Docker image, whose docs map the port to `127.0.0.1`).
2. A one-time pairing code printed in the terminal: 8 characters from a 31-character alphabet, valid 10 minutes, single use. After 5 wrong codes the code is replaced and the attempt is logged.
3. Each session token is 32 random bytes (base64url), valid for the life of the bridge process. It crosses the socket once, in `paired`. Every later `hello` uses challenge-response (bridge protocol 2): the extension sends a key id (a labeled SHA-256 of the token) and a fresh nonce; the bridge answers with its own nonce and an HMAC-SHA-256 proof keyed by the token; the extension checks that proof before it sends its own, and accepts `ready` only after it. A proof covers both nonces and a role label, so it cannot be replayed on another connection or reflected as the other side's. The code is in `packages/bridge/src/auth.ts`, shared by both sides.
4. The `/extension` socket accepts only `Origin: chrome-extension://<id>` for an allowed ID (default: the pinned dev ID, plus `--extension-id`). The Playwright relay socket refuses any request that has an `Origin` header and requires a random 32-byte path secret.
5. The extension attaches the debugger only to the tab the user started the scan on, only during that scan. It refuses `cdp-*` messages for any other tab.
6. Interactive engines run only after a per-origin opt-in stored in the extension.
7. No page content leaves the machine unless the user configured an AI provider in the bridge config.

Defaults: host `127.0.0.1`, port `7341`, WebSocket path `/extension`, protocol version `1`.

### Permissions and the pinned ID

Manifest permissions: `sidePanel`, `storage`, `scripting`, `activeTab`, `debugger`, `tabs`. Host permissions cover `localhost` and `127.0.0.1`; any other site is granted per site, at the first scan, as an optional host permission. Minimum Chrome is 125.

`debugger` is a required permission in v1. Optional-permission prompts cannot be automated in tests, and the debugger is only ever attached to the scanned tab during a scan (rule 5). Revisit before a Chrome Web Store listing.

The manifest carries a public `key`, so the unpacked extension always has the ID `cbfmbgnafidlcfmidaicggbincmphfcb`. The private key was discarded. The bridge allows that ID by default. A Chrome Web Store build gets a different ID, added with `clear-a11y connect --extension-id`.

### Saved scans

A Local scan is saved as `.clear-a11y/extension/<yyyymmdd-hhmmss>-<id>/report.json` and `report.html` (`--no-save` turns this off). They are ordinary reports, so `clear-a11y review`, `retest`, `issues` and `fix` work on them.

### Follow-ups

Team mode (connect to the self-hosted server with per-user identity), guided review inside the extension, flow recording into Playwright tests and scheduled scans, a Chrome Web Store listing, and a real Chrome version in the relay's `Browser.getVersion`. These are unchecked items in `docs/ROADMAP.md`.

## Threat model

| Threat                                                                 | What stops it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A malicious web page tries to reach the bridge from the user's browser | Rule 4: the `/extension` socket accepts only a `chrome-extension://` origin for an allowed ID, and the relay socket refuses any request with an `Origin` header. Web pages always send one. Rule 2: a connection cannot do anything before pairing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Another local process connects to the port                             | It cannot get a session token without the pairing code (rules 2 and 3), and the relay's path secret keeps it off the Playwright socket (rule 4). A process that can read the user's terminal or files already runs as the user; this is not defended.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Someone on the local network, with the bridge in Docker                | Rule 1: the image may bind `0.0.0.0` only inside the container, and the documented `-p 127.0.0.1:7341:7341` keeps the port off the network. Running the image with a bare `-p 7341:7341` removes that protection; the docs warn against it. Rules 2 to 4 still apply.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A malicious program holds the port instead of the real bridge          | Defended on reconnect. After pairing, the extension never sends its session token: the program on the port must prove it holds the token (rule 3) before the extension proves the same, and `ready` is accepted only after that proof. A program squatting on the port sees a key id and a nonce, neither of which helps it, and the extension disconnects from it with an error in the panel. The stored token is kept for the real bridge. **Not defended:** first-time pairing is not mutually authenticated. If a program holds the port and the user types a pairing code into the panel anyway, it can accept the code and pose as the bridge; it could then attach the debugger to the tab the user scans, during that scan (rule 5), and show wrong findings. The real bridge cannot start while the port is taken, so there is no real code in the terminal to type. Authentication happens when the socket connects; there is no channel binding, which on loopback matters only to a program that already runs as the user. |
| Page prompt injection, where page text tries to steer an AI judge      | Existing rule: page text is data, and AI findings are never `violation` without a deterministic check (AGENTS.md). Rule 7: no AI call happens unless the user configured a provider.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The copy of the user's session leaks from the isolated browser         | It holds one origin's cookies and localStorage, is a temporary 0600 file deleted after the scan (or, after a crash, when the bridge next starts), and is created only after the per-site opt-in (rule 6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Consequences

- Testers can audit signed-in, hand-built state with every engine, and the benchmark covers the code they run.
- Local mode needs a second program (`clear-a11y connect`) and a pairing step. Solo needs nothing but finds less (axe-core only).
- Chrome shows an "is debugging this browser" banner during Local scans. Chrome pages (`chrome://`, the Web Store) cannot be scanned, and cross-origin iframes are limited.
- `debugger` is a broad permission. The mitigation is the narrow way we use it (rule 5), not the manifest. A store listing may need a different design.
- Interactive engines see a fresh load of the URL with copied cookies, not the in-memory state of the user's tab.
- New public package `@clear-a11y/bridge` and a new private app `apps/extension`. No Finding schema change.
- A new command, `clear-a11y connect`, and a CLI Docker image.

## Alternatives considered

- **Port each engine into the extension.** Rejected: a second implementation of every check, no benchmark parity, and the keyboard and visual engines need real input events and viewport control.
- **Run interactive engines directly on the user's tab through the relay.** Rejected: keyboard walks, state exploration and resizing change focus, open menus and can submit forms in the page the user is working in. The relay still serves read-only engines in place.
- **Native messaging instead of a loopback socket.** Rejected for v1: it needs an installer and a per-OS manifest, which breaks `npx` and Docker. The pairing code and origin check give a similar guarantee.
- **Optional `debugger` permission.** Rejected for v1: its prompt cannot be automated in tests. Revisit before a store listing.
- **No pairing, trust the extension origin only.** Rejected: any local process can send any `Origin` header, so the origin alone is not authentication.
