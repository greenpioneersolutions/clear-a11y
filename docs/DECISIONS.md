# Decisions log

Small decisions made while building Clear A11Y: what we chose, why, and what we rejected. Decisions that change the architecture, the Finding schema, the provider policy or a public API also get an ADR in [`docs/adr/`](adr/README.md).

## Where the decisions are

One file per decision in [`docs/decisions/`](decisions/), named `YYYY-MM-DD-<slug>.md`. List them with:

```sh
ls docs/decisions
```

File names sort by date. To search them, use `grep -ri <term> docs/decisions`.

This page is not a list of decisions and is never edited when you add one, so pull requests that each record a decision don't conflict here.

## Adding a decision

1. Create `docs/decisions/YYYY-MM-DD-<slug>.md`, using the date you made the decision and a short lowercase slug (letters, digits and hyphens). If the name is already taken, add `-2`.
2. Use this format:

   ```md
   ## YYYY-MM-DD: Short title

   - **Decision:** What we chose.
   - **Why:** The reason.
   - **Alternatives:** What else we considered and why we didn't pick it.
   ```

3. Don't edit this page or any other index. Link to the decision file from the code or docs that depend on it.

## History

Until 2026-12-19 this was a single append-only file. It was split into one file per entry with the text unchanged (relative links were adjusted for the new folder). Entries without a date of their own (for example "Requested core/browser changes" notes from the bootstrap slices) took the date of the entry before them and the slice or wave they came from as a prefix, such as `2026-10-31-s03-requested-core-browser-changes.md`. Entries from the same day now sort by name; for the original order, see the file before the split: `git show f151b5af:docs/DECISIONS.md`.
