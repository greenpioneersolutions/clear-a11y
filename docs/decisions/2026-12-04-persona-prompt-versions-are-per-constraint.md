## 2026-12-04: Persona prompt versions are per constraint

- **Decision:** `PERSONA_PROMPT_VERSIONS` maps each constraint to its prompt version. The screen-reader prompt is v2 (it explains `announced`); keyboard-only and voice-control stay at v1, and `PERSONA_PROMPT_VERSION` keeps meaning their version. The synthetic screen-reader recordings move to `promptVersion: 2`.
- **Why:** Prompts are versioned files and recordings key on the version they were made with. Bumping one shared number would invalidate every persona recording for a change to one prompt.
- **Alternatives:** One shared version (re-records unrelated personas); editing v1 in place (breaks the rule that a prompt change gets a new version).
