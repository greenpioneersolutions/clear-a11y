import {
  duplicateLabelFix,
  findDuplicateLabels,
  labelDuplicateRule,
  trimLabelEnd,
  type LabelledField,
} from './label-duplicate.js';

const field = (selector: string, label: string, more: Partial<LabelledField> = {}) => ({
  selector,
  label,
  form: 0,
  groups: [],
  heading: 'Checkout',
  ...more,
});

describe('at/label-duplicate', () => {
  it('has rule metadata', () => {
    expect(labelDuplicateRule.id).toBe('at/label-duplicate');
    expect(labelDuplicateRule.wcag).toEqual(['2.4.6']);
    expect(labelDuplicateRule.tier).toBe('needs-review');
  });

  it('finds two fields in one form with the same label and nothing to tell them apart (GDS)', () => {
    const sets = findDuplicateLabels([
      field('#n1', 'Name'),
      field('#n2', 'Name:'),
      field('#email', 'Email'),
    ]);
    expect(sets.map((s) => s.fields.map((f) => f.selector))).toEqual([['#n1', '#n2']]);
    expect(sets[0]?.label).toBe('Name');
  });

  it('ignores case, accents, required markers and "(optional)"', () => {
    const sets = findDuplicateLabels([field('#a', 'Street *'), field('#b', 'street (optional)')]);
    expect(sets).toHaveLength(1);
  });

  it('passes the same label inside differently named fieldsets', () => {
    expect(
      findDuplicateLabels([
        field('#s', 'Street', { groups: ['Shipping address'] }),
        field('#b', 'Street', { groups: ['Billing address'] }),
      ]),
    ).toEqual([]);
  });

  it('passes the same label under different headings shown on screen (ACT cc0f0a passed 5)', () => {
    expect(
      findDuplicateLabels([
        field('#s', 'Name', { heading: 'Shipping' }),
        field('#b', 'Name', { heading: 'Billing' }),
      ]),
    ).toEqual([]);
  });

  it('flags fields told apart only by headings moved off screen (ACT cc0f0a failed 4)', () => {
    const sets = findDuplicateLabels([
      field('#s', 'Name:', { heading: '', anyHeading: 'Shipping address' }),
      field('#b', 'Name:', { heading: '', anyHeading: 'Billing address' }),
    ]);
    expect(sets).toHaveLength(1);
    expect(duplicateLabelFix(sets[0]!)).toContain('"Shipping address", "Billing address"');
    expect(duplicateLabelFix(sets[0]!)).toContain('<legend>');
  });

  it('passes the same label in different table rows or different forms', () => {
    expect(
      findDuplicateLabels([
        field('#q1', 'Quantity', { row: 'Blue shirt' }),
        field('#q2', 'Quantity', { row: 'Red shirt' }),
        field('#e1', 'Email', { form: 0 }),
        field('#e2', 'Email', { form: 1 }),
      ]),
    ).toEqual([]);
  });

  it('leaves labels with no letters or digits to at/label-no-text', () => {
    expect(findDuplicateLabels([field('#a', '*'), field('#b', '*')])).toEqual([]);
  });

  it('suggests a prefix when nothing on the page names the difference', () => {
    const [set] = findDuplicateLabels([field('#a', 'Street:'), field('#b', 'Street:')]);
    expect(duplicateLabelFix(set!)).toContain('"Billing street"');
  });

  it('trims trailing markers without a regex, fast on long input', () => {
    expect(trimLabelEnd('Name: *  ')).toBe('Name');
    const long = `Name${' :'.repeat(50_000)}x`;
    const start = performance.now();
    expect(trimLabelEnd(long)).toBe(long);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
