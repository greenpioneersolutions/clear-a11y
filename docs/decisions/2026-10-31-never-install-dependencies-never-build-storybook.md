## 2026-10-31: Never install dependencies, never build Storybook

- **Decision:** Clear A11Y only runs `<package manager> run <one dev script>`. If the package has dependencies and no `node_modules` (package or repo root), the runtime layer stops with a message telling the user to install them. `storybook build`/`storybook dev` are never run; an unbuilt Storybook gets a notice explaining `storybook build` or `--storybook-url`.
- **Why:** Installs run lifecycle scripts (`postinstall`) and hit the network; builds run repo config. Both are the user's call. Packages with no dependencies (like `fixtures/repos/static-app-sample`) don't need the check.
- **Alternatives:** `npm ci --ignore-scripts` (still network, still slow, still surprising).
