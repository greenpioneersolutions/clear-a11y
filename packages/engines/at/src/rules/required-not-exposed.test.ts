import {
  detectRequiredNotExposed,
  requiredNotExposedRule,
  type RequiredNotExposedInput,
} from './required-not-exposed.js';

describe('at/required-not-exposed', () => {
  const base: RequiredNotExposedInput = {
    visibleLabel: 'Email *',
    spokenLabel: 'Email *',
    required: false,
    asteriskExplained: false,
  };

  it('has rule metadata', () => {
    expect(requiredNotExposedRule.id).toBe('at/required-not-exposed');
    expect(requiredNotExposedRule.wcag).toEqual(['1.3.1']);
  });

  it('detects an asterisk with no required state', () => {
    expect(detectRequiredNotExposed(base)).toEqual({ cue: 'asterisk', tier: 'likely' });
    // Inserted with CSS, or hidden from screen readers.
    expect(detectRequiredNotExposed({ ...base, spokenLabel: 'Email' })).toEqual({
      cue: 'asterisk',
      tier: 'likely',
    });
  });

  it('detects the word "required" that screen readers do not hear', () => {
    expect(
      detectRequiredNotExposed({ ...base, visibleLabel: 'Email (required)', spokenLabel: 'Email' }),
    ).toEqual({ cue: 'word', tier: 'likely' });
  });

  it('asks when the asterisk is read in the name and the page explains it', () => {
    expect(detectRequiredNotExposed({ ...base, asteriskExplained: true })).toEqual({
      cue: 'asterisk',
      tier: 'needs-review',
    });
    // Explained, but hidden from screen readers: they never hear it.
    expect(
      detectRequiredNotExposed({ ...base, spokenLabel: 'Email', asteriskExplained: true }),
    ).toEqual({ cue: 'asterisk', tier: 'likely' });
  });

  it('does not flag a required field, a name that says required, or a label with no cue', () => {
    expect(detectRequiredNotExposed({ ...base, required: true })).toBeNull();
    expect(
      detectRequiredNotExposed({
        ...base,
        visibleLabel: 'Email (required)',
        spokenLabel: 'Email (required)',
      }),
    ).toBeNull();
    expect(detectRequiredNotExposed({ ...base, spokenLabel: 'Email, required' })).toBeNull();
    expect(
      detectRequiredNotExposed({ ...base, visibleLabel: 'Email', spokenLabel: 'Email' }),
    ).toBeNull();
    expect(
      detectRequiredNotExposed({
        ...base,
        visibleLabel: 'Phone (not required)',
        spokenLabel: 'Phone',
      }),
    ).toBeNull();
  });
});
