/**
 * Prompt-injection hardening, part 3: a deterministic guard. Candidate text that reads like
 * instructions to an AI is flagged `needs-review` and can never produce a `pass`, whatever the
 * model answers. Patterns are deliberately specific so ordinary page copy doesn't trip them.
 *
 * The detector lives in `@clear-a11y/core` (`src/instruction-text.ts`) so engines can use it too
 * (engine-at's `at/alt-text-instructions`); this module re-exports it, so there is one list.
 */
export { collectStrings, findInstructionLikeText, INSTRUCTION_PATTERNS } from '@clear-a11y/core';
