# syntax=docker/dockerfile:1
#
# Clear A11Y CLI, running `clear-a11y connect` for the Chrome extension. Build from the repository root:
#
#   docker build -f apps/cli/Dockerfile -t clear-a11y/cli .
#   (or: pnpm nx run cli:docker-build)
#
#   podman build --format docker --ignorefile apps/cli/Dockerfile.dockerignore -f apps/cli/Dockerfile -t clear-a11y/cli .
#   (or: pnpm nx run cli:podman-build)
#
# This file must build and run under both Docker and Podman (docs/adr/0029-container-runtimes.md).
# Use only instructions both support; CI checks both with tools/containers/smoke.sh. The examples
# below are Docker's; docs/containers.md has the Podman equivalents (bind mounts need
# --userns=keep-id there).
#
# Run it:
#
#   mkdir -p .clear-a11y
#   docker run --rm -it -p 127.0.0.1:7341:7341 --user "$(id -u):$(id -g)" -e HOME=/tmp \
#     -v "$PWD/.clear-a11y:/data" clear-a11y/cli
#
# The app runs as the non-root pwuser. A bind mount is owned by your host user (or by root when Docker
# creates a missing folder), so pwuser may not be able to write to it. `--user "$(id -u):$(id -g)"`
# runs as you (HOME=/tmp gives Chromium a writable home), and `mkdir -p` makes sure the folder is yours. Or use a named volume, which Docker
# seeds from the image's /data (owned by pwuser):
#
#   docker run --rm -it -p 127.0.0.1:7341:7341 -v clear-a11y-data:/data clear-a11y/cli
#
# If saving still fails, the scan result is sent to the extension anyway and a warning is logged.
#
# Interactive engines run in a browser inside the container, where `localhost` is the container: they
# cannot reach a dev server on the host's localhost. Read-only checks still work on those pages.
#
# The `127.0.0.1:` in -p matters. Inside the container the bridge listens on 0.0.0.0 (the only way
# Docker can forward to it), so the host side of the mapping is what keeps it private. Without the
# prefix Docker publishes the port on every network interface and anyone on your network could reach
# the pairing endpoint. CLEAR_A11Y_CONTAINER=1 (set below) is what allows the non-loopback bind.
#
# The base image must match the Playwright version in pnpm-workspace.yaml (catalog `playwright`)
# so the bundled browsers fit the library. Renovate's "playwright" group bumps both together.

ARG PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.61.1-noble

# ---- build: install the workspace, build the CLI and its libraries, deploy a pruned copy ----
FROM ${PLAYWRIGHT_IMAGE} AS build
WORKDIR /repo
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    NX_DAEMON=false \
    NX_NO_CLOUD=true \
    CI=true
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm nx run cli:build
# Production dependencies only, with workspace packages copied in (their dist/ folders).
RUN pnpm --filter clear-a11y deploy --prod /out

# ---- runtime: browsers come from the Playwright image, the app runs as the non-root pwuser ----
FROM ${PLAYWRIGHT_IMAGE} AS runtime
ENV NODE_ENV=production \
    CLEAR_A11Y_CONTAINER=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=build --chown=root:root /out /app
RUN mkdir -p /data && chown pwuser:pwuser /data
USER pwuser
VOLUME ["/data"]
EXPOSE 7341
ENTRYPOINT ["node", "dist/main.js"]
CMD ["connect", "--host", "0.0.0.0", "--out", "/data/extension"]
