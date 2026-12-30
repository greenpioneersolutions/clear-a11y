/**
 * Field values in evidence. A field's live value can hold what a person or a recorded flow typed
 * (a password, a card number), and redaction finds a secret only when it appears whole, so a
 * value cut short could leak the start of one. Values of sensitive fields are never put in
 * evidence, and on a page a recorded flow reached no field value is (ADR 0036, section 4).
 */

/** `autocomplete` tokens of fields whose value is a secret or payment data. */
const SECRET_TOKENS = new Set(['one-time-code', 'current-password', 'new-password']);

/**
 * True for a password field, or one whose `autocomplete` names a password, a one-time code or
 * card data (`cc-*`). Pure.
 */
export function isSensitiveField(field: { type: string; autocomplete?: string }): boolean {
  if (field.type.toLowerCase() === 'password') return true;
  return (field.autocomplete ?? '')
    .toLowerCase()
    .split(/\s+/)
    .some((token) => SECRET_TOKENS.has(token) || token.startsWith('cc-'));
}

/**
 * The field value a finding may carry as evidence: none on a flow step or for a sensitive field,
 * otherwise `value`. Pure.
 */
export function valueForEvidence(
  field: { type: string; autocomplete?: string; value: string },
  flowStep: boolean | undefined,
): string | undefined {
  if (flowStep === true || isSensitiveField(field)) return undefined;
  return field.value;
}
