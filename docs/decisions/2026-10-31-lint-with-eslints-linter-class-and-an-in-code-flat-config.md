<!-- From slice S09 (repo static) -->
<!-- From slice S09 (repo static layer) -->

## 2026-10-31: Lint with ESLint's `Linter` class and an in-code flat config

- **Decision:** The repo static layer reads each source file itself (after a safe directory walk) and lints it in memory with `new Linter({ configType: 'flat' })` and flat-config objects built in `packages/repo/src/static/eslint-config.ts`, with `allowInlineConfig: false`.
- **Why:** `Linter` does no file-system config lookup at all, which is a stronger guarantee than `new ESLint({ overrideConfigFile: true })`: the repo's `eslint.config.*`, `.eslintrc*`, `package.json#eslintConfig` and `.eslintignore` can't be loaded even by accident. It also gives us the parsed AST (`getSourceCode()`), so element descriptions, spread-prop detection and the enclosing component name come from the real AST instead of text heuristics. Ignoring inline config means `eslint-disable` comments can't hide a barrier from an audit (the react-sample `Banner.tsx` fixture proves it).
- **Alternatives:** `ESLint` class with `overrideConfigFile: true` (what the slice text suggested): also safe, but loads files and ignores itself and gives no AST access; re-parsing each file with the TS parser to describe elements would duplicate work.
