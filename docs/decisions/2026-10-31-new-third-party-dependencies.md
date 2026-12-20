## 2026-10-31: New third-party dependencies

- **Decision:** Added to the pnpm catalog: `@actions/core` ^3.0.1 (inputs, outputs, annotations; ESM) and `esbuild` ^0.28.2 (devDependency of the action, bundling only).
- **Why:** `@actions/core` is GitHub's own toolkit for the runner's file commands (`GITHUB_OUTPUT` delimiters etc.). esbuild is the standard bundler for JavaScript actions; Vite 8 (rolldown) is not set up for Node CLI bundles here.
- **Alternatives:** Hand-written output file commands (easy to get the delimiter handling wrong); `@vercel/ncc` (wraps webpack, slower, less control over externals).
