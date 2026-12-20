## 2026-10-31: ConfigSchema describes its own fields

- **Decision:** Every `ConfigSchema` field (and `ViewportSchema`) carries a `.describe()` text, moved verbatim from `apps/docs/scripts/config-descriptions.ts`, which now holds only the `repo.*` fallback entries. The generator prefers schema descriptions, falls back to the file, and fails on an undescribed option, an orphan fallback or a fallback that duplicates a schema description.
- **Why:** S15 request; one source of truth for config descriptions that also shows up in `z.toJSONSchema`. The generated configuration reference is byte-for-byte the same.
- **Alternatives:** Describing `RepoConfigSchema` too (packages/repo; possible follow-up, kept out of scope).
