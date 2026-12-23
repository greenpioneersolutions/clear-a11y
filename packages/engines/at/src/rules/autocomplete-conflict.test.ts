import {
  autocompleteConflictRule,
  detectTokenConflicts,
  parseAutofill,
  type TokenField,
} from './autocomplete-conflict.js';

const field = (selector: string, autocomplete: string | null, over: Partial<TokenField> = {}) => ({
  selector,
  label: '',
  autocomplete,
  form: '1',
  group: '',
  ...over,
});

describe('at/autocomplete-conflict', () => {
  it('has rule metadata', () => {
    expect(autocompleteConflictRule.id).toBe('at/autocomplete-conflict');
    expect(autocompleteConflictRule.wcag).toEqual(['1.3.5']);
    expect(autocompleteConflictRule.tier).toBe('likely');
  });

  it('parses autofill detail tokens', () => {
    expect(parseAutofill('section-a shipping work tel webauthn')).toEqual({
      section: 'section-a',
      mode: 'shipping',
      contact: 'work',
      field: 'tel',
    });
    expect(parseAutofill('Billing Postal-Code')).toEqual({ mode: 'billing', field: 'postal-code' });
    expect(parseAutofill('off')).toBeUndefined();
    expect(parseAutofill('on')).toBeUndefined();
    expect(parseAutofill('')).toBeUndefined();
    expect(parseAutofill(null)).toBeUndefined();
    expect(parseAutofill('shipping nonsense')).toBeUndefined();
  });

  describe('mixed shipping and billing in one group', () => {
    it('reports the fields that disagree with the group question', () => {
      const conflicts = detectTokenConflicts([
        field('#street', 'shipping street-address', { group: 'g', groupName: 'Billing address' }),
        field('#town', 'billing address-level2', { group: 'g', groupName: 'Billing address' }),
        field('#postcode', 'billing postal-code', { group: 'g', groupName: 'Billing address' }),
      ]);
      expect(conflicts).toEqual([
        expect.objectContaining({
          kind: 'mixed-sections',
          selector: '#street',
          tier: 'likely',
          expected: 'billing street-address',
          related: ['#town', '#postcode'],
        }),
      ]);
    });

    it('uses most fields when the group question is silent', () => {
      const conflicts = detectTokenConflicts([
        field('#a', 'shipping address-line1', { group: 'g', groupName: 'Address' }),
        field('#b', 'shipping address-level2', { group: 'g', groupName: 'Address' }),
        field('#c', 'billing postal-code', { group: 'g', groupName: 'Address' }),
      ]);
      expect(conflicts.map((c) => [c.selector, c.expected])).toEqual([
        ['#c', 'shipping postal-code'],
      ]);
    });

    it('reads the group question in German, French, Spanish, Italian and Portuguese', () => {
      for (const groupName of [
        'Lieferadresse',
        'Adresse de livraison',
        'Dirección de envío',
        'Indirizzo di spedizione',
        'Endereço de entrega',
      ]) {
        const conflicts = detectTokenConflicts([
          field('#a', 'billing street-address', { group: 'g', groupName }),
          field('#b', 'billing address-level2', { group: 'g', groupName }),
          field('#c', 'shipping postal-code', { group: 'g', groupName }),
        ]);
        expect(conflicts.map((c) => c.selector)).toEqual(['#a', '#b']);
      }
    });

    it('accepts separate shipping and billing groups in one form', () => {
      expect(
        detectTokenConflicts([
          field('#s1', 'shipping street-address', { group: 'ship' }),
          field('#s2', 'shipping postal-code', { group: 'ship' }),
          field('#b1', 'billing street-address', { group: 'bill' }),
          field('#b2', 'billing postal-code', { group: 'bill' }),
        ]),
      ).toEqual([]);
    });

    it('does not compare fields outside groups', () => {
      expect(
        detectTokenConflicts([
          field('#s', 'shipping postal-code'),
          field('#b', 'billing postal-code'),
        ]),
      ).toEqual([]);
    });
  });

  describe('split fields', () => {
    it('reports an expiry month with no year when an untokened field sits next to it', () => {
      const conflicts = detectTokenConflicts([
        field('#exp-month', 'cc-exp-month', { group: 'exp' }),
        field('#exp-year', null, { group: 'exp' }),
      ]);
      expect(conflicts).toEqual([
        expect.objectContaining({
          kind: 'split-part-missing',
          selector: '#exp-month',
          tier: 'likely',
          expected: 'cc-exp-year',
          related: ['#exp-year'],
        }),
      ]);
    });

    it('asks when the only candidates are elsewhere in the form', () => {
      const [c] = detectTokenConflicts([
        field('#exp-month', 'cc-exp-month'),
        field('#exp-year', null),
      ]);
      expect(c).toMatchObject({ tier: 'needs-review', expected: 'cc-exp-year' });
    });

    it('stays quiet when the form has no field that could be the missing part', () => {
      expect(detectTokenConflicts([field('#exp-month', 'cc-exp-month')])).toEqual([]);
    });

    it('stays quiet when another check already reports the missing part', () => {
      expect(
        detectTokenConflicts([
          field('#exp-month', 'cc-exp-month', { group: 'exp' }),
          field('#exp-year', null, { group: 'exp', expected: 'cc-exp-year' }),
        ]),
      ).toEqual([]);
    });

    it('reports the whole token next to its parts', () => {
      const conflicts = detectTokenConflicts([
        field('#exp-month', 'cc-exp-month', { group: 'exp' }),
        field('#exp-year', 'cc-exp', { group: 'exp' }),
      ]);
      expect(conflicts).toEqual([
        expect.objectContaining({
          selector: '#exp-year',
          tier: 'likely',
          expected: 'cc-exp-year',
          whole: true,
        }),
      ]);
    });

    it('needs day, month and year of birth together, but accepts month and year alone', () => {
      const missing = detectTokenConflicts([
        field('#d', 'bday-day', { group: 'dob' }),
        field('#m', 'bday-month', { group: 'dob' }),
        field('#y', null, { group: 'dob' }),
      ]);
      expect(missing.map((c) => c.expected)).toEqual(['bday-year']);
      expect(
        detectTokenConflicts([
          field('#m', 'bday-month', { group: 'dob' }),
          field('#y', 'bday-year', { group: 'dob' }),
          field('#other', null),
        ]),
      ).toEqual([]);
    });

    it('accepts complete split fields, and parts in different sections', () => {
      expect(
        detectTokenConflicts([
          field('#m', 'cc-exp-month'),
          field('#y', 'cc-exp-year'),
          field('#p', 'tel-local-prefix'),
          field('#s', 'tel-local-suffix'),
          field('#note', null),
        ]),
      ).toEqual([]);
    });
  });

  describe('two fields with one purpose', () => {
    it('asks about two fields in one form with exactly the same token', () => {
      const conflicts = detectTokenConflicts([
        field('#line1', 'address-line1', { label: 'Address line 1' }),
        field('#line2', 'address-line1', { label: 'Address line 2' }),
      ]);
      expect(conflicts).toEqual([
        expect.objectContaining({
          kind: 'duplicate-purpose',
          selector: '#line2',
          tier: 'needs-review',
          related: ['#line1'],
        }),
      ]);
    });

    it('skips confirmation fields, new-password pairs and fields told apart by other tokens', () => {
      expect(
        detectTokenConflicts([
          field('#email', 'email', { label: 'Email' }),
          field('#email2', 'email', { label: 'Confirm email' }),
          field('#pw', 'new-password', { label: 'Password' }),
          field('#pw2', 'new-password', { label: 'Password' }),
          field('#home', 'home tel', { label: 'Home phone' }),
          field('#work', 'work tel', { label: 'Work phone' }),
          field('#ship', 'shipping postal-code'),
          field('#bill', 'billing postal-code'),
          field('#s1', 'section-old postal-code'),
          field('#s2', 'section-new postal-code'),
          field('#de', 'email', { label: 'E-Mail-Adresse wiederholen' }),
          field('#it', 'email', { label: 'Conferma email' }),
          field('#pt', 'email', { label: 'Confirme o e-mail' }),
        ]),
      ).toEqual([]);
    });

    it('does not compare fields in different forms or outside any form or group', () => {
      expect(
        detectTokenConflicts([
          field('#a', 'email', { form: '1' }),
          field('#b', 'email', { form: '2' }),
          field('#c', 'email', { form: '' }),
          field('#d', 'email', { form: '' }),
        ]),
      ).toEqual([]);
    });

    it('leaves a field another check already reported', () => {
      expect(
        detectTokenConflicts([
          field('#line1', 'address-line1'),
          field('#line2', 'address-line1', { expected: 'address-line2' }),
        ]),
      ).toEqual([]);
    });
  });

  it('reports each field once', () => {
    const conflicts = detectTokenConflicts([
      field('#m', 'billing cc-exp-month', { group: 'g', groupName: 'Delivery' }),
      field('#y', null, { group: 'g' }),
      field('#s', 'shipping postal-code', { group: 'g', groupName: 'Delivery' }),
      field('#m2', 'billing cc-exp-month', { group: 'g', groupName: 'Delivery' }),
    ]);
    const selectors = conflicts.map((c) => c.selector);
    expect(new Set(selectors).size).toBe(selectors.length);
  });

  it('handles long adversarial labels quickly', () => {
    const label = `${'confirm '.repeat(5000)}x`;
    const start = Date.now();
    detectTokenConflicts([field('#a', 'email', { label }), field('#b', 'email', { label })]);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
