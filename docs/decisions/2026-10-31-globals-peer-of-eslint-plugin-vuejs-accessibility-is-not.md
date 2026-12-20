## 2026-10-31: `globals` peer of eslint-plugin-vuejs-accessibility is not declared

- **Decision:** `@clear-a11y/repo` does not list `globals`; pnpm (and npm 7+) install the plugin's peer automatically.
- **Why:** `@nx/dependency-checks` rejects a dependency our code doesn't import.
- **Alternatives:** Declaring it and suppressing the lint rule.
