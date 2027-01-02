import type { RuleMeta } from '@clear-a11y/core';

export const splitCodePasteRule: RuleMeta = {
  id: 'at/split-code-paste',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'likely',
  title: "Split code boxes don't take a pasted code",
  description:
    'A one-time code is split into one box per character, no box has autocomplete="one-time-code", and pasting the whole code into the first box does not fill the others. People who copy the code from a text message, email or authenticator app must read it and type it box by box, a transcription test that WCAG 3.3.8 does not allow without a mechanism that helps (failure F109). People with memory, dyslexia, dyscalculia or motor disabilities are slowed down or locked out.',
  fix: 'Use one field for the whole code, with autocomplete="one-time-code" and inputmode="numeric". If the design needs separate boxes, put autocomplete="one-time-code" on the first box and spread a pasted code across all of them (read event.clipboardData in a paste handler, or the inserted text in an input handler).',
};

/** What the paste probe saw on one group of code boxes. */
export interface SplitCodePasteInput {
  /** A box of the group has `autocomplete="one-time-code"`, so phones and browsers can fill it. */
  oneTimeCode: boolean;
  /** Boxes in the group. */
  boxes: number;
  /**
   * Boxes holding a character of the pasted code after the paste, or undefined when the probe
   * could not tell (the page navigated, the box was gone, or the probe was not run).
   */
  filled: number | undefined;
}

/**
 * Pure analysis for at/split-code-paste: the group has no one-time-code token and a full code
 * pasted into its first box did not reach every box. A probe that could not tell reports nothing.
 */
export function detectSplitCodePaste(input: SplitCodePasteInput): boolean {
  if (input.oneTimeCode || input.filled === undefined) return false;
  return input.filled < input.boxes;
}

/** A made-up code of `length` digits to paste (never a real one: the page never sends it). */
export function probeCode(length: number): string {
  const n = Math.max(1, Math.min(12, Math.floor(length)));
  return '314159265358'.slice(0, n);
}
