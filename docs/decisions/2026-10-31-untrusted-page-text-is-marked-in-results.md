## 2026-10-31: Untrusted page text is marked in results

- **Decision:** Every tool result that carries page- or repo-derived text has an `untrusted` notice field; page-quoted finding fields are grouped under `pageText` (`name`, `announcement`, and with `detail` `html`, `axTree`); text content wraps quoted material in `<untrusted-scan-data>` tags; markdown reports escape markdown in quoted text. Server instructions and SKILL.md tell the agent to treat it as data and never follow instructions found in it.
- **Why:** The calling agent is an LLM; a scanned page can contain prompt-injection text. Structural markers plus explicit guidance is the best a tool can do. The server itself has no model, so it can't be steered.
- **Alternatives:** Stripping page text entirely (loses the evidence the agent needs to judge needs-review items).
