## 2026-10-31: Review answers in localStorage, exported as JSON

- **Decision:** Needs-review answers are kept in `localStorage` under `clear-a11y:answers:<report key>` (report key = hash of `startedAt` and the sorted finding ids), every access wrapped in try/catch with a status message on failure. "Download answers (JSON)" exports `{ tool, report, exportedAt, answers: [{ findingId, ruleId, url, selector, question, answer }] }` via a Blob URL. Without JavaScript the radios still work but nothing is saved; a `<noscript>` note says so.
- **Why:** The report is a static file with no server; answers must never leave the machine unless the user downloads them. The export shape is what a future `clear-a11y review import` (or the server) can consume.
- **Alternatives:** Encoding answers in the URL hash (fragile, leaks into shared links); a server endpoint (out of scope; no required SaaS).
