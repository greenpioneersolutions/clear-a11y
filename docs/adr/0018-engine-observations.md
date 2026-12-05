# ADR 0018: Engines share observations through the runner

- Status: Accepted
- Date: 2026-12-04

## Context

The new `ai/aria-communication` judge reviews what assistive technology users are told, including the live region, `role="status"` and `role="alert"` messages that appear after an action. `engine-at` already presses buttons and submits forms with an announcement recorder attached (`status-message-not-announced`, `error-not-announced`), so it hears exactly those messages and knows which control triggered each one. The AI engine needs them.

Engines must not import each other (AGENTS.md, "Engines never import other engines"), and coordination belongs in `runner`. The AI engine could repeat the presses itself, but that doubles the page interactions, drifts from what engine-at does, and engine-at's probes run on fresh pages that the AI engine doesn't get.

## Decision

1. **An observation type in `@clear-a11y/browser`**, next to `PageContext`:

   ```ts
   interface Observation {
     kind: 'announcement';
     politeness: 'polite' | 'assertive';
     text: string; // up to 500 characters
     region: string; // selector of the live region
     trigger?: { selector: string; action: 'press' | 'submit' | 'replay' };
   }
   ```

   `PageContext` gets two optional members: `recordObservation(o)` for engines that produce observations, and `observations()` for engines that read them. They are scoped to one page, state and viewport.

2. **Readers declare themselves.** `Engine.readsObservations?: true`. The AI engine sets it; engine-at records.

3. **The runner orders engines in each page state:** read-only engines that don't read observations, then mutating engines (each on a fresh page, as before), then read-only readers on the shared page, which is still open. Engines that don't produce or read observations run as before. The runner keeps at most 200 observations per page view (`MAX_OBSERVATIONS`).

4. **Observations are data, not findings.** They never appear in the report on their own. A reader that uses one says so in its own finding's evidence (for example `trigger` in the AI judge's input).

5. **Page text in observations is untrusted**, like all page content. The AI judges put it inside the delimited `<page_data>` block and run the prompt-injection check on it.

## Consequences

- engine-at and the AI engine stay independent; either can be disabled. Without engine-at the judge still reads messages on screen in the current state; without the AI engine the observations are dropped.
- Readers run last in each state, so an engine that wants observations can't also be the first to run. That is fine for judges, which are the slow part anyway.
- New optional members on `PageContext` and `Engine`. Engines and contexts written before this keep working: the members are optional and default to "no observations".
- The pattern is general (`kind` is a union of one). Later producers, such as a focus walker sharing the focus path, can add kinds without changing the contract.

## Alternatives considered

- **The AI engine repeats engine-at's presses.** Rejected: double the interactions, drift between two copies of the probe logic, and the presses mutate the shared page the AI engine reads.
- **A runner-level "announcements" phase before the engines.** Rejected: it moves engine-at's probe logic into `runner`, where detection logic doesn't belong.
- **Read engine-at's findings instead.** Rejected: engine-at only reports messages that weren't announced; the judge needs the ones that were, to check what they say.
