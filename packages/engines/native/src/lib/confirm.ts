import type { Finding } from '@clear-a11y/core';

/**
 * Raises the confidence of findings a real screen reader's speech confirms (ADR 0015 pattern):
 * never adds, removes or re-tiers a finding. Implemented in Task 11.
 */
export function confirmNativeFindings(
  findings: readonly Finding[],
  _spoken: readonly string[],
): Finding[] {
  return [...findings];
}
