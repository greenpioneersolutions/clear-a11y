# ADR 0011: Remote MCP on the self-hosted server

- Status: Accepted
- Date: 2026-12-04

## Context

`@clear-a11y/mcp` runs on the developer's machine over stdio: the agent starts it, it drives a local headless browser, and it can read local repos and write report files the agent then opens. Teams asked to point agents at one shared server instead (no Playwright on every laptop, scans of staging from inside the network), and the self-hosted server already has a token, an SSRF guard and limits.

A remote endpoint changes the threat model. Whoever holds the token, or any web page that can make the user's browser call the server, gets to drive a browser inside your network. Tools that read local paths or run repo code make no sense on a server and would be dangerous there.

The tools were in `apps/mcp`, and an app may not import another app (`type:app` boundary), so the server could not reuse them without copying.

## Decision

- **Shared package.** The tools, schemas, store, context and `SKILL.md` move to `@clear-a11y/mcp-tools` (`type:feature`, public). `apps/mcp` is the stdio entry point and re-exports the package; its build copies `SKILL.md` in so `@clear-a11y/mcp/SKILL.md` keeps working. Nothing is duplicated.
- **Remote profile in the tools, not in the server.** `createContext({ remote })` takes a `checkTarget` hook, a page cap and a concurrency limit. With it, `createServer` offers only `scan_url`, `keyboard_walk`, `get_findings` and `get_report` (not `scan_repo`, and not the knowledge tools and resources from ADR 0008, which stay local); tool output never shows server paths (no `reportDir`, no screenshot paths, no report path); screenshots are off; `get_report` returns markdown, JSON or SARIF inline and refuses HTML; scans the store forgets are deleted from disk. stdio behaviour is unchanged.
- **Endpoint.** `POST /mcp` on the NestJS server, Streamable HTTP, **stateless** (a new MCP server per request over one shared context: store, browser, limit). `GET` and `DELETE` answer 405. Off by default (`CLEAR_A11Y_MCP=on`).
- **Auth and origin.** `/mcp` always needs the bearer token (the server refuses to start with MCP on and no token). Requests with an `Origin` header must come from `CLEAR_A11Y_MCP_ALLOWED_ORIGINS`; requests without one (agents, CLIs) pass. This blocks DNS rebinding and cross-site calls from a browser.
- **Targets.** Every URL a tool opens goes through the server's SSRF guard (`ALLOWED_TARGETS`, else public addresses only) before the browser starts. When `HOST` is not loopback, `ALLOWED_TARGETS` is **mandatory** with MCP on, so a leaked token can only scan listed sites. Redirects and sub-requests during a scan are covered by the browser-level egress guard (ADR 0012).
- **Load.** Scans run in the API process with one shared browser, `CLEAR_A11Y_MCP_MAX_CONCURRENT` (default 1) at a time; more are refused with a "busy" tool error rather than queued, so an agent gets an answer at once. Progress notifications stream over the request's event stream while a scan runs.

## Consequences

- A team can give every developer's agent the behavioural engines with one `claude mcp add --transport http ... --header "Authorization: Bearer ..."`.
- Remote agents can't scan repos, get HTML reports or screenshot crops. They use the local server or the CLI for that.
- Everyone with the token shares one scan list. That fits "one team, one token" and the slice's "no multi-tenant" rule; per-user isolation would need accounts.
- `@clear-a11y/mcp-tools` is a new public package; open work on `apps/mcp/src` (for example new tools) now belongs in `packages/mcp-tools/src`.

## Alternatives considered

- **Server imports `apps/mcp`.** Breaks the app-to-app boundary; fixing the architecture is the rule.
- **Sessionful Streamable HTTP.** Session ids, resumability and server-to-client streams add state to clean up and a second place to authorize, for no feature we need: the tools are request/response with progress.
- **Queue remote scans through the existing job queue.** Fits long crawls, but MCP tool calls expect an answer in the same request; a refused "busy" call is clearer than a silent wait. Scheduled and API scans keep using the queue.
- **OAuth.** Out of scope for this slice (no hosted service or accounts); the bearer token matches the rest of the API.
- **Rate limiting per request.** One tool call is several MCP requests; the concurrency cap bounds what matters (browsers).
