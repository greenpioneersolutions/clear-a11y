## 2026-10-31: Story → source fallback is the story's export line

- **Decision:** Runtime findings first go through S09's `mapFindingsToSource`, with hints (source attributes on the element or an ancestor, React debug info) read from a fresh load of the story or page for every finding's selector (also for elements of other states, which usually exist hidden). Findings still without a source get `{ file: <importPath resolved in the repo>, line: <line of the story's CSF export>, component: <story title> }` and `evidence.data.sourceMatch.strategy = "story-file"` (confidence 0.5).
- **Why:** Every story finding should be actionable in SARIF; the story file is always correct as a location even when the component can't be identified, and the export line is cheap to find (`storyExportLine`).
- **Alternatives:** Line 1 (less useful); leaving `source` empty (slice asks for importPath as the fallback).
