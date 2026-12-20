# ADR 0012: Browser egress guard for server scans

- Status: Accepted
- Date: 2026-12-04

## Context

The server checks every scan target before queuing it and again before the scan starts: the origin must be in `ALLOWED_TARGETS`, or the host must resolve only to public addresses. The browser then loads the page, and from there the check no longer applied. The browser followed redirects, loaded images, frames and scripts, opened WebSockets and resolved DNS on its own, so an allowed page could make the server's browser reach `http://169.254.169.254/` or an internal admin service. The server README listed this as a known limit, and the decisions log had a request open for a browser-level filter (S12, [`docs/decisions/2026-10-31-s12-requested-core-browser-changes.md`](../decisions/2026-10-31-s12-requested-core-browser-changes.md)). With scheduled crawls (ADR 0010) and remote MCP (ADR 0011), more of the browser's traffic is driven by people other than the operator.

Playwright's `route()` handlers don't see redirect hops the browser follows, and the browser resolves DNS itself, so a JavaScript-level filter can't pin connections to checked addresses.

## Decision

- **A forwarding proxy in `@clear-a11y/browser`.** `startEgressGuard({ allowlist, lookup })` listens on 127.0.0.1. Plain HTTP arrives in absolute form; HTTPS and WebSockets arrive as `CONNECT` tunnels. For each request the guard resolves the host itself and applies `decideEgress`: an origin in the allowlist may use any address; anything else must resolve only to public addresses (the same address classes as the target check). It then connects to the address it checked, so a DNS answer that changes later can't redirect it. Refused requests get `403` and are reported through `onBlock`.
- **Every request goes through it.** `launchBrowser({ egress })` starts Chromium with the guard as its proxy and `--proxy-bypass-list=<-loopback>`, which removes Chromium's built-in bypass for `localhost`, so loopback is checked too. `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` stops WebRTC from sending UDP around the proxy. QUIC is not used with an HTTP proxy. Redirect hops, sub-resources, frames, workers, fetches and sockets are all individual proxy requests.
- **Navigation check in the runner.** With `ScanOptions.egress` (and `KeyboardWalkOptions.egress`), each page must land, after redirects, on an allowed target (`vetTarget`: the allowlist when set, otherwise a public address). Otherwise it is recorded as a page error and not analyzed, naming the guard's block when there was one. So a redirect from a listed site to an unlisted one is reported, not scanned.
- **The SSRF rules move to `@clear-a11y/browser`** (`parseAllowlist`, `isNonPublicAddress`, `vetTarget`, `checkTarget`), shared by the server, the runner and the guard.
- **Where it is on.** The server's worker (API and scheduled scans) and the remote MCP endpoint always pass the `ALLOWED_TARGETS` policy. The CLI, the local MCP server, watch mode and the desktop app don't: they scan what the person at the keyboard asked for, often on localhost.

## Consequences

- Closes the redirect and DNS-rebinding gap for server scans; the "known limit" note is gone from the server README.
- Pages on allowed targets can still load public third-party resources (CDNs, fonts, analytics), as before. Private addresses are reachable only for origins the operator listed.
- Scan traffic takes one extra local hop. Each new destination resolves through Node's resolver rather than Chromium's.
- Running the server container on a network without a route to internal services is still good defence in depth, and is now recommended rather than required.

## Alternatives considered

- **Playwright `route()` filter.** Doesn't see browser-followed redirects or the resolved address; a DNS answer could still change between check and connection.
- **Follow redirects manually** (`route.fetch({ maxRedirects: 0 })` per navigation). Covers navigations only, not sub-resources, frames or sockets, and changes how pages load.
- **Chromium host-resolver rules.** Map names but can't express "public addresses only" or pin to the checked answer per request.
- **Network policy only** (container firewall). Good practice, but outside the project's control; the guard makes the default safe.
