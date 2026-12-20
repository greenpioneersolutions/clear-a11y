## 2026-10-31: Prompts are versioned files shipped in the package

- **Decision:** `packages/ai/prompts/system.v1.md` plus one `<judge>.v1.md` per judge, with frontmatter (`id`, `version`, `wcag`) and exactly one `{{page_data}}` slot; loaded with `new URL('../../prompts/…', import.meta.url)` (same depth from `src/lib` and `dist/lib`); `prompts` is in the package `files`. A prompt change is a new version file plus a `promptVersion` bump, never an edit of a released version. A unit test checks every file's name, frontmatter and placeholder.
