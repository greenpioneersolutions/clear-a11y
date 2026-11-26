# Keep this image aligned with the Playwright version in pnpm-workspace.yaml.
FROM mcr.microsoft.com/playwright:v1.61.1-noble

ENV COREPACK_HOME=/opt/corepack \
    NX_DAEMON=false \
    NX_NO_CLOUD=true \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

WORKDIR /workspace
