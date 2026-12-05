# ADR 0009: A voice control engine and persona

- Status: Accepted
- Date: 2026-12-04

## Context

People who control the computer by voice (Dragon, Apple Voice Control, Windows Voice Access) say what they see: "click Subscribe". The software looks for an actionable node of the accessibility tree whose accessible name matches the words. One match is clicked, several are numbered, and none does nothing. "Show numbers" (or "show grid") is the fallback, and it only numbers elements the tree exposes as controls.

Our engines already cover parts of this: axe-core and `at/label-in-name` check WCAG 2.5.3 Label in Name when the name differs from the control's own text, and `at/role-missing` and `keyboard/click-not-focusable` catch some clickable elements that are not controls. Several voice-specific barriers were missing:

- a field or checkbox whose visible label sits next to it (not in a `<label>`) while its `aria-label` says something else;
- clickable text with a delegated handler (React and most frameworks attach one listener at the root), which has no click listener of its own for the existing rules to see;
- several buttons with the same name, where every command needs a number;
- icon-only controls whose name the user has to guess.

The task also asked for a persona that completes tasks by voice alone, like the keyboard-only and screen-reader personas.

## Decision

1. **A new engine, `@clear-a11y/engine-voice`** (`packages/engines/voice`, made with the engine generator, tags `type:engine`, `scope:voice`, `publish:public`). It is read-only (`mutatesPage: false`): it collects visible actionable accessibility-tree nodes with their visible labels, plus elements that look clickable but are not exposed, over CDP, and resolves spoken commands with small pure functions. Five rules:

   | Rule                         | WCAG  | Tier         |
   | ---------------------------- | ----- | ------------ |
   | `voice/no-match`             | 2.5.3 | likely       |
   | `voice/ambiguous-name`       | 2.4.6 | needs-review |
   | `voice/non-actionable-match` | 4.1.2 | likely       |
   | `voice/no-visible-label`     | 2.5.3 | needs-review |
   | `voice/hidden-from-numbers`  | 4.1.2 | likely       |

   None is a `violation`. The engine models voice software rather than running it, and products differ in details (Voice Control also searches visible text; Dragon matches words anywhere in a name), so a person confirms before CI fails.

2. **The runner coordinates.** The engine is registered in `packages/runner/src/engines.ts` and its rules in `rules.ts`. It imports no other engine. Overlaps with existing rules on the same element are merged by the runner's overlap table (ADR 0005): `voice/no-match` joins the label-in-name group, and `voice/non-actionable-match` and `voice/hidden-from-numbers` join `at/role-missing`.

3. **A `voice-control` persona constraint** in `@clear-a11y/ai`. The persona sees the visible text and may only `say` a command (`click <words>`, `show numbers`, `click <number>`) or dictate into the focused field. The executor resolves commands against the accessibility tree with a copy of the engine's matching rules (engines never import each other, and personas live in `ai`). A deterministic planner says the words on screen and falls back to numbers; an AI planner uses a versioned prompt (`persona-voice-control.v1.md`). A blocked run is `persona/task-blocked` with cause `not-exposed` and WCAG 4.1.2 + 2.5.3.

4. **A minimal `packages/core` change:** `engines.voice` (default `true`) and a free-form `voice` config section, like the other engines. No Finding schema change; the benchmark layer `voice` comes from the engine name (`engine-voice`).

## Consequences

- Voice-specific barriers have their own rules, evidence (the command, the visible label, the accessible name, what the command reached, the number "show numbers" gives) and a fix.
- The engine runs by default and adds no network access, secrets or new runtime dependencies beyond `zod`.
- The matching rules exist twice (engine and persona). They are small and documented as a pair; a change to one needs the same change to the other.
- Delegated handlers are inferred from "tab stop + pointer cursor". An element that has both but does nothing is a false positive; that's why those findings are `likely`, not `violation`.

## Alternatives considered

- **Add the rules to engine-at.** Rejected: the rules model a different assistive technology with its own command language, and a separate engine keeps the layer measurable in the benchmark (`voice`) and switchable in config.
- **Click each control by voice in the engine.** Rejected: the engine would change the page for every other engine. The persona does the clicking, for declared tasks only.
- **Make the persona import engine-voice.** Not allowed: `ai` and engines are both `type:engine`, and engines never import each other. Moving the matcher into `core` was also rejected: `core` holds the schema and shared types, not analysis.
