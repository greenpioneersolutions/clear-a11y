## 2026-10-31: Bundling workarounds

- **Decision:** The bundle banner defines `require`, `__filename` and `__dirname` for bundled CommonJS code; a small esbuild plugin replaces `require.resolve("<bare package>")` in bundled node_modules files with the package name (eslint-plugin-vuejs-accessibility's legacy config and fdir's picomatch probe call it at load time); `mainFields` is left at esbuild's Node default (`main` first) because esquery's ESM build breaks ESLint's `require("esquery")`.
- **Why:** Each was a runtime failure found by running the bundle outside the workspace. The `require.resolve` calls only record or probe a path; the package is inlined anyway.
- **Alternatives:** Shipping a production `node_modules` with the action (large, slow checkout of the action repo, platform-specific binaries).
