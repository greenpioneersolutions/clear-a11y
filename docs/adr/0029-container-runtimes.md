# ADR 0029: Docker and Podman are both supported container runtimes

- Status: Accepted
- Date: 2026-12-07

## Context

Clear A11Y ships two container images: the CLI image (`apps/cli/Dockerfile`, runs `clear-a11y connect` for the Chrome extension) and the API server image (`apps/server/Dockerfile`). Until now the build targets, the docs and every example command assumed Docker, and nothing ever built either image in CI.

Many teams can't or won't run Docker. Red Hat, Fedora and many government and enterprise environments standardise on Podman; some organisations avoid Docker Desktop's licence; some security policies require rootless containers with no daemon running as root. AGENTS.md principle 5 asks that Clear A11Y be open and self-hostable, which includes running on the container tools people actually have.

The two runtimes run the same images, but they differ in ways that break copied commands:

- Podman builds OCI-format images by default, and the OCI format has no field for `HEALTHCHECK`, so Podman drops it with only a warning.
- We keep ignore rules in per-Dockerfile files (`apps/<app>/Dockerfile.dockerignore`), a BuildKit feature. Current Podman (5.x and later) reads them too; older Podman (for example 4.9 on Ubuntu 24.04) is not documented to, and would then send the whole repository, including `node_modules`, `.env` files and auth state, into the build.
- Rootless Podman maps your user ID to root inside the container, so `--user "$(id -u):$(id -g)"` alone does not make a bind mount writable. It needs `--userns=keep-id`.
- Podman resolves short image names such as `redis:7` through the system's registry settings, and on some systems asks which registry you meant, or refuses when it can't ask. `--link` does not exist in Podman (and is legacy in Docker).

## Decision

**Docker and Podman are both first-class.** Users choose; neither is required. Concretely:

1. **One Dockerfile per image, no Containerfile copies.** Both runtimes build the same `apps/<app>/Dockerfile`. Dockerfiles use only instructions and features both runtimes support. A Docker-only feature (for example a BuildKit-only syntax) needs a change to this ADR first.
2. **Build targets for both:** `<app>:docker-build` and `<app>:podman-build`. The Podman target passes `--format docker` (keeps `HEALTHCHECK`) and `--ignorefile apps/<app>/Dockerfile.dockerignore` (applies the ignore rules on every Podman version).
3. **Commands that work in both are preferred.** Docs use fully qualified image names (`docker.io/library/redis:7`) and user-defined networks instead of `--link`.
4. **One page for container instructions:** [docs/containers.md](../containers.md). Every Docker command there has a Podman equivalent next to it, and every real difference is listed in its "Where Docker and Podman differ" table. Other pages (the extension guide, self-hosting, the server README) give the common command and link there rather than keeping their own copies.
5. **CI proves it.** `.github/workflows/containers.yml` builds both images with both runtimes and runs `tools/containers/smoke.sh`, which uses the same flags as the docs: it starts each image, checks the server's health check survived the build, runs a real scan (Chromium inside the container) against a fixture page and checks the seeded barrier is found, checks the bridge is reachable through the `127.0.0.1` port mapping, and checks the documented bind-mount flags leave a writable folder owned by the host user. It runs on pull requests that touch the images, the bridge or server code, or the Playwright version, and weekly to catch runtime updates on the CI runner.
6. **Rules for future changes:**
   - A PR that changes a Dockerfile, an ignore file, a container command in the docs, or the bridge's or server's startup behaviour keeps both runtimes working and documented. The PR template has a checkbox for this.
   - If the two runtimes need different commands or flags, the difference goes in the table in docs/containers.md and the smoke test covers both paths.
   - If something can only work on one runtime, that is a decision: amend this ADR (or supersede it) in the same PR. Dropping support for either runtime needs a new ADR.

## Consequences

- Podman users get a documented, tested path, including rootless Podman on Linux and Podman on macOS.
- Dockerfiles are limited to what both runtimes support. Today nothing we use is affected.
- Container docs carry two sets of commands. Keeping them on one page limits the upkeep.
- CI gains four jobs (two runtimes × two images), each about 10 minutes, only when relevant files change and weekly.
- The images are built in CI for the first time, so a Playwright upgrade that forgets the base image tag now fails a check instead of shipping.
- No change to the Finding schema or any public package API. The image's `CLEAR_A11Y_CONTAINER=1` setting is unchanged; it was never Docker-specific.

## Alternatives considered

- **Docker only, and tell Podman users to use the `docker` alias.** Rejected: the alias passes commands through unchanged, so the health check, bind-mount and short-name problems above still hit those users.
- **Podman only.** Rejected: Docker is still what most developers have, and it would break existing users.
- **A separate `Containerfile` for Podman.** Rejected: two files drift; one file used by both is the point.
- **A root `.dockerignore` or `.containerignore` instead of `--ignorefile`.** Rejected for the same reason as in the original Docker decision ([`docs/decisions/2026-10-31-docker.md`](../decisions/2026-10-31-docker.md)): one root file would apply to every future image, and the two images need different rules.
- **Docs only, no CI.** Rejected: nothing built the images before, and the docs were already wrong for Podman without anyone noticing. Only a test keeps two runtimes in step.
