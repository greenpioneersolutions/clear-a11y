## 2026-10-31: Markdown summary escaping policy

- **Decision:** `toMarkdownSummary` (reporter) escapes page-derived text with `escapeMarkdown` (HTML specials to entities, all Markdown-significant ASCII punctuation backslash-escaped, whitespace collapsed, zero-width space after `@` and `#`, truncated) and `markdownCode` (code span with a fence longer than any backtick run, `|` escaped inside tables). Only links we generate (W3C Understanding URLs) are Markdown links. The only HTML in the output is our own `<details>`/`<summary>`.
- **Why:** Job summaries and PR comments render GitHub Markdown; page text must not inject HTML, links, images, table cells, headings or mentions. Code spans show selectors exactly while rendering nothing.
- **Alternatives:** Stripping characters (loses information people need to find the element); HTML-only escaping (leaves Markdown links and mentions).
