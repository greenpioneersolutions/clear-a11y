# syntax=docker/dockerfile:1
#
# Clear A11Y CLI, running `clear-a11y connect` for the Chrome extension. Build from the repository root:
#
#   docker build -f apps/cli/Dockerfile -t clear-a11y/cli .
#   (or: pnpm nx run cli:docker-build)
#
# Run it:
#
#   docker run --rm -it -p 127.0.0.1:7341:7341 -v "$PWD/.clear-a11y:/data" clear-a11y/cli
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
