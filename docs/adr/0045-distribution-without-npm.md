# ADR 0045: Distribution without npm

- Status: Proposed (needs the maintainer's decision; until then the clone-only decision of 2026-12-07 stands and nothing below changes)
- Date: 2027-01-01

## Context

Today there is one way to get Clear A11Y: clone the repository, run `corepack enable` and `pnpm install`, install Playwright's Chromium, build the CLI, and run it. On 2026-12-07 we decided that Clear A11Y runs from a clone and that nothing is published to npm. Commits `1226b561` ("run the MCP server from a local clone, not npm") and `54c38aa2` ("make every run instruction work from a local clone") rewrote the docs to match, and the README says "for now you run it from a clone". The npm release machinery was left in place and unused on purpose. This ADR does not propose npm.

That path suits developers and coding agents. It does not suit the people that guided review, the Chrome extension, the desktop app and Atlas are built for: testers and accessibility teams who don't run a Node toolchain. Issue #125 asks whether anything should exist next to the clone, and what.

What the repository already has:

- **Container images.** `apps/cli/Dockerfile` (runs `clear-a11y connect`, the extension's local engine, or any other CLI command) and `apps/server/Dockerfile` (the self-hosted API server and workers). Both are based on the Playwright image, so the browser is inside. `.github/workflows/containers.yml` builds both with Docker and with Podman and runs `tools/containers/smoke.sh` ([ADR 0029](0029-container-runtimes.md)). Nothing pushes them anywhere. [RFC 0003](../rfcs/0003-atlas.md) (Atlas, accepted 2027-01-01) has the server serve Atlas, so the server image is also how a team would run Atlas.
- **The extension.** `pnpm nx run extension:build` writes `apps/extension/dist`, which you load unpacked. The manifest carries a public `key`, so every unpacked copy has the same ID, `cbfmbgnafidlcfmidaicggbincmphfcb`, and the bridge trusts that ID by default. [ADR 0027](0027-chrome-extension.md) says no Web Store listing is planned and lists what one needs first: make `debugger` an optional permission with Solo mode when it is refused, and add the store build's extension ID to the bridge's defaults.
- **The desktop app.** `apps/desktop/electron-builder.yml` packages an unpacked app only (`target: dir`, `identity: null`, `publish: null`). Installers, code signing, notarization and auto-update were left for a later release wave.
- **The release workflow.** `.github/workflows/release.yml` runs `nx release` (version from conventional commits, `CHANGELOG.md`, the `v<version>` tag, a GitHub release), publishes the `publish:public` packages to npm with provenance, and pushes the built GitHub Action to the `action-v<major>` branch. It is started by hand, on `main` only, and has never done a real release. `v0.1.0` is tagged in git but nothing is on npm.

Constraints from AGENTS.md: releases come from CI only and nobody publishes from their own machine; contributors and forks build and test with no secrets and no network beyond package registries; containers work on Docker and Podman (ADR 0029).

## Options

The options are not exclusive.

| Option                                                                               | Who it helps                                                                                                                                 | What it costs                                                                                                                                                                                                                                  | Risk                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Stay clone-only** (today)                                                       | Developers and coding agents                                                                                                                 | Nothing                                                                                                                                                                                                                                        | Testers and teams without Node tooling stay out. The tools built for them (extension, desktop, Atlas) reach almost nobody.                                                                                                                                                   |
| **B. Container images on GHCR** for the CLI and the server (with Atlas), built by CI | Teams with Docker or Podman: a tester running the extension's Local mode, a team sharing Atlas on one machine, CI pipelines that scan a site | The images and their smoke test exist. CI needs a job that builds, pushes and attests them. GHCR works with the workflow's own `GITHUB_TOKEN`, so no stored secret. Each image is about 2 GB because of the Playwright base.                   | Publishing is a public release step, and a bad image is pulled by others until the next release. People still need a container runtime. Interactive engines in the CLI container can't reach a dev server on the host's `localhost` (noted in `apps/cli/Dockerfile`).        |
| **C. GitHub Release downloads:** the extension as a zip, desktop installers          | Testers                                                                                                                                      | The zip is the existing build output, zipped: no signing, no account. Installers need Electron packaging per platform, plus an Apple Developer account (yearly fee) for signing and notarization and a Windows certificate or signing service. | The zip: load-unpacked needs Chrome's developer mode, which some managed browsers block, and it never updates itself. Unsigned installers: macOS blocks them behind a System Settings override and Windows SmartScreen warns, which teaches users to click through warnings. |
| **D. Chrome Web Store listing**                                                      | Testers and anyone with Chrome: one click, automatic updates                                                                                 | The ADR 0027 checklist (optional `debugger` with a Solo fallback, the store ID in the bridge defaults), a store developer account, a privacy policy, and a review for every release                                                            | `debugger` is a broad permission and may not pass review as designed (ADR 0027). Someone has to own the store account. Review can delay a release.                                                                                                                           |

## Decision (proposed)

**Phase 1: keep the clone as the supported developer path, and add two CI-built downloads that need no Node toolchain and no paid signing.**

1. **Container images for the CLI and the server** (option B), pushed to the GitHub Container Registry as `ghcr.io/greenpioneersolutions/clear-a11y-cli` and `ghcr.io/greenpioneersolutions/clear-a11y-server`, tagged with the release version (`0.2.0`), the minor line (`0.2`) and `latest`.
   - Built only by CI, from the release tag, with the same Dockerfiles and flags that `containers.yml` already tests.
   - Before pushing, each image passes `tools/containers/smoke.sh`. After pushing, the pulled image passes it again under both Docker and Podman, including the server's health check, so what people pull is what ADR 0029 promises.
   - Signed build provenance through GitHub artifact attestations, so anyone can check an image was built from this repository by this workflow (`gh attestation verify`).
   - `linux/amd64` and `linux/arm64` if the smoke test passes on both (the Playwright base image has both); `amd64` alone otherwise.
2. **The extension as a zip on the GitHub release** (option C, extension only): `clear-a11y-extension-<version>.zip`, the `extension:build` output, with a SHA-256 checksum and a provenance attestation. Users unzip it and load it unpacked. The pinned `key` keeps the ID the bridge already trusts, so Local mode pairs with the CLI image with no extra flags. Solo mode needs nothing else.
3. **The extension zip and the CLI image come from the same tag**, because the extension and the bridge must speak the same protocol version (docs/extension.md, "The extension and the CLI don't match").

**Deferred:**

- **Desktop installers**, until code signing is funded and decided. Shipping unsigned installers would teach users to click past security warnings. The unpacked app from a clone keeps working.
- **Chrome Web Store**, until the ADR 0027 checklist is done (optional `debugger`, Solo fallback when it is refused, the store ID in the bridge defaults) and someone owns the store account. The ROADMAP item stays open.

**npm stays off.** This ADR publishes nothing to npm and does not change the clone-only decision for the CLI, MCP server or Playwright fixture.

**The release machinery is repurposed, not removed.** `release.yml` keeps what doesn't need npm: `nx release` for the version, changelog, tag and GitHub release, and the GitHub Action job. The npm publish steps, the `npm` environment and `NPM_TOKEN` are removed. Two jobs are added after the release job, the way the action job already works (check out `v<version>`, then build): one builds, smoke-tests, pushes and attests the images, the other builds, zips, checksums and attests the extension and attaches it to the GitHub release. They are jobs in `release.yml` rather than a separate workflow started by the tag, because a tag pushed with the workflow's `GITHUB_TOKEN` does not start other workflows. The release job runs in a GitHub environment with required reviewers, so a maintainer approves every release, though it holds no secret. `docs/release.md` is rewritten to match. The `publish:public` tags stay: they still mark what may not depend on private code.

## Consequences

- A tester can run the extension with every engine by loading one zip and running one `docker run` or `podman run` command. A team can run the server and Atlas from one image. Neither needs Node, pnpm or a clone.
- Releases stay CI-only (AGENTS.md: never publish locally). Contributors and forks still build and test with no secrets: the new jobs run only in `release.yml`, on `main`, with the workflow's own token.
- Each release becomes a public act with a support cost: images and zips that others download. A release now waits for the container builds and smoke tests, which take about 10 minutes per image and runtime in `containers.yml` today.
- The images are large (about 2 GB), because they carry Chromium. That is the price of needing nothing else installed.
- The zip doesn't update itself. Users download the next release by hand, and docs/extension.md says so.
- Docs to change when this lands: the README quickstart (a "without a clone" path next to the clone path), docs/containers.md (pull instead of build, for both runtimes), docs/extension.md (install from the zip), docs/self-hosting.md and the Atlas docs (pull the server image), docs/release.md, and the docs site's getting-started page.
- No change to the Finding schema or any public package API.
- **Nothing changes until the maintainer accepts this ADR.** Each adopted part then becomes its own issue: the images, the zip, the `release.yml` rework and the docs. Changes to `.github/workflows/` belong to the orchestrator, not to the lane that wrote this ADR.

## Alternatives considered

- **Stay clone-only (A).** Costs nothing, but leaves out exactly the people the extension, desktop app and Atlas are for.
- **Publish to npm.** Out of scope: the 2026-12-07 decision stands, and npm still needs Node, pnpm or npx, and a separate Chromium install, so it would not help testers.
- **Unsigned desktop installers now.** Rejected: macOS blocks them behind a System Settings override and Windows SmartScreen warns. Asking testers, of all people, to override security warnings is the wrong habit to build. A Linux AppImage doesn't need signing and could ship earlier if someone asks for it.
- **Chrome Web Store first (D).** Best experience for testers, but it is blocked on design work (the optional `debugger` permission) and an account decision, and review may still ask for changes. The zip gets testers the same extension now.
- **Push images on every merge to `main`.** Rejected: it turns every merge into a public release, and users would pull untested snapshots. Images come from release tags only.
- **Docker Hub instead of GHCR.** It needs a stored token and an account outside GitHub. GHCR uses the workflow's own token and sits next to the source.
- **A separate workflow started by the release tag.** Rejected: tags pushed with `GITHUB_TOKEN` don't start workflows, so it would need a personal access token, which is a secret we don't otherwise need.
