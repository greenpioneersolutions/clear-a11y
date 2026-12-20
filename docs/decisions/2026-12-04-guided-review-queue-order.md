<!-- From guided review (packages/review) -->

## 2026-12-04: Guided review queue order

- **Decision:** Pages with `needs-review` findings come first, then pages whose least certain finding is `likely`, then pages with only violations. Within a page: viewport, the default state, then each hidden state; within a page state: `needs-review`, `likely`, `violation`.
- **Why:** The brief asks for needs-review first and for each page to load once. A strict global tier order would reload pages up to three times. Ranking pages by their least certain finding keeps the judgment calls first and loads every page and state once.
- **Alternatives:** Strict tier order across all pages (more reloads, and the tester loses context between visits to the same page).
