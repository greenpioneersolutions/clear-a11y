import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const codeCopyBlockedRule: RuleMeta = {
  id: 'at/code-copy-blocked',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'needs-review',
  title: "Code shown on screen can't be copied",
  description:
    'A sign-in code shown on the page (a verification or pairing code, backup codes, an authenticator setup key) cannot be selected (user-select: none) or the page cancels copying it. People must read it and retype it somewhere else, a transcription test that WCAG 3.3.8 does not allow without a mechanism that helps. People with dyslexia, memory or motor disabilities, and screen reader users who hear it character by character, make mistakes or give up. Whether another way to copy it exists (a Copy button) needs a person to check.',
  fix: 'Let people select and copy the code: remove user-select: none and any copy handler that cancels the event. A "Copy code" button next to it helps too.',
};

/** Words around a code that is part of signing in or setting up sign-in. */
const AUTH_CONTEXT = phraseMatcher([
  'verification code',
  'verification codes',
  'security code',
  'one time code',
  'one time password',
  'sign in code',
  'login code',
  'log in code',
  'backup code',
  'backup codes',
  'recovery code',
  'recovery codes',
  'recovery key',
  'setup key',
  'secret key',
  'pairing code',
  'authenticator',
  'two factor',
  '2fa',
  'two step',
  'mfa',
  'otp',
]);

/**
 * Pure: does this text look like a code to copy? 4 to 40 letters and digits after removing
 * single spaces and dashes between groups, with at least one digit, and either no lower-case
 * letters ("4821 9033", "ABCD-1234", "JBSWY3DPEHPK3PXP") or at least 8 characters with two
 * digits and two letters ("a7k2m9q4"). Words and sentences are not codes.
 */
export function looksLikeShownCode(text: string): boolean {
  const t = text.trim();
  if (t.length < 4 || t.length > 64) return false;
  let chars = '';
  let prevSep = true;
  for (const ch of t) {
    if (ch === ' ' || ch === '-') {
      if (prevSep) return false;
      prevSep = true;
      continue;
    }
    const digit = ch >= '0' && ch <= '9';
    const letter = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
    if (!digit && !letter) return false;
    chars += ch;
    prevSep = false;
  }
  if (prevSep || chars.length < 4 || chars.length > 40) return false;
  let digits = 0;
  let lower = 0;
  for (const ch of chars) {
    if (ch >= '0' && ch <= '9') digits++;
    else if (ch >= 'a' && ch <= 'z') lower++;
  }
  if (digits === 0) return false;
  if (lower === 0) return true;
  return chars.length >= 8 && digits >= 2 && chars.length - digits >= 2;
}

/** Pure: a code-shaped text next to sign-in words, which the copy probe may try. */
export function isSignInCode(text: string, context: string): boolean {
  return looksLikeShownCode(text) && AUTH_CONTEXT.test(context.slice(0, 800));
}

export interface ShownCodeInput {
  /** The element's own text. */
  text: string;
  /** Text around it: its heading, label or region, bounded by the caller. */
  context: string;
  /** The element or an ancestor has `user-select: none`. */
  selectNone: boolean;
  /** A cancelable `copy` on it was cancelled and nothing was put on the clipboard instead. */
  copyCancelled: boolean;
}

export type CodeCopyProblem = 'select-none' | 'copy-cancelled';

/**
 * Pure analysis for at/code-copy-blocked: a code-shaped text next to sign-in words ("verification
 * code", "backup codes", "setup key") that can't be selected or whose copy is cancelled. Returns
 * the problems found, empty when none.
 */
export function detectCodeCopyBlocked(input: ShownCodeInput): CodeCopyProblem[] {
  if (!isSignInCode(input.text, input.context)) return [];
  const problems: CodeCopyProblem[] = [];
  if (input.selectNone) problems.push('select-none');
  if (input.copyCancelled) problems.push('copy-cancelled');
  return problems;
}
