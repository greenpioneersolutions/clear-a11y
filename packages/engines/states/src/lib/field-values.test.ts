import { isSensitiveField, valueForEvidence } from './field-values.js';

describe('field values in evidence', () => {
  it('knows password, one-time code and card fields', () => {
    expect(isSensitiveField({ type: 'password' })).toBe(true);
    expect(isSensitiveField({ type: 'text', autocomplete: 'one-time-code' })).toBe(true);
    expect(isSensitiveField({ type: 'text', autocomplete: 'section-a current-password' })).toBe(
      true,
    );
    expect(isSensitiveField({ type: 'text', autocomplete: 'new-password' })).toBe(true);
    expect(isSensitiveField({ type: 'tel', autocomplete: 'billing cc-number' })).toBe(true);
    expect(isSensitiveField({ type: 'text', autocomplete: 'cc-csc' })).toBe(true);
    expect(isSensitiveField({ type: 'email', autocomplete: 'email' })).toBe(false);
    expect(isSensitiveField({ type: 'text' })).toBe(false);
  });

  it('never carries a sensitive value, and no value at all on a flow step', () => {
    const secret = 'x'.repeat(120);
    expect(valueForEvidence({ type: 'password', value: secret }, false)).toBeUndefined();
    expect(
      valueForEvidence({ type: 'text', autocomplete: 'cc-number', value: '4111' }, undefined),
    ).toBeUndefined();
    // On a flow step even an ordinary field's value stays out: it may start with a secret.
    expect(valueForEvidence({ type: 'text', value: secret.slice(0, 80) }, true)).toBeUndefined();
    expect(valueForEvidence({ type: 'text', value: '12/2020' }, false)).toBe('12/2020');
  });
});
