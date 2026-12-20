## 2026-11-01: Tiers for the new engine-at rules

- **Decision:**
  - `at/media-captions-missing` (1.2.2, 1.2.4): `needs-review`; `likely` only when the browser reports an audio track and no transcript is offered. Live sources (`srcObject` MediaStream or infinite duration) report 1.2.4 only.
  - `at/media-alternative-missing` (1.2.1, 1.2.3, 1.2.5): `needs-review`; skipped for live sources and hidden background audio.
  - `at/audio-autoplay-no-control` (1.4.2): `likely`.
  - `at/autocomplete-missing` (1.3.5): `likely`; invalid tokens are left to axe `autocomplete-valid`.
  - `at/auth-paste-blocked` (3.3.8): `likely` (0.85 for cancelled paste, 0.6 for `autocomplete="off"` on a login password).
  - `at/character-key-shortcut` (2.1.4), `at/motion-actuation` (2.5.4), `at/drag-without-alternative` (2.5.7, 2.5.1): `needs-review` with a yes/no question.
  - `at/pointer-down-action` (2.5.2): `likely`.
- **Why:** None of these is unambiguous enough for `violation`: captions can be burned in or in-stream, a video may need no description, another sign-in method can satisfy 3.3.8, 2.1.4 allows shortcuts that can be turned off, 2.5.2 exempts essential down-events, 2.5.4/2.5.7 depend on whether an equivalent control exists. AGENTS.md: ambiguous interpretation means `needs-review` or `likely`.
- **Alternatives:** `violation` for cancelled paste on password fields (Understanding 3.3.8 names it as a failure, but an alternative method on the same page passes the criterion).
