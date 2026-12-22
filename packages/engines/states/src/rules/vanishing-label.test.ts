import {
  detectVanishingLabel,
  identifying,
  namesFieldPurpose,
  vanishingLabelRule,
  type LabelReading,
  type LabelText,
} from './vanishing-label.js';

const text = (t: string, how: LabelText['how'] = 'label'): LabelText => ({
  text: t,
  how,
  selector: `#${how}`,
});

const empty = (placeholder: string, texts: LabelText[] = []): LabelReading => ({
  placeholder,
  texts,
  hasValue: false,
});
const typed = (texts: LabelText[] = []): LabelReading => ({
  placeholder: '',
  texts,
  hasValue: true,
});

describe('states/vanishing-label', () => {
  it('has rule metadata', () => {
    expect(vanishingLabelRule.id).toBe('states/vanishing-label');
    expect(vanishingLabelRule.wcag).toEqual(['3.3.2']);
    expect(vanishingLabelRule.tier).toBe('likely');
  });

  it('reports a label drawn inside the field that hides once the field has a value', () => {
    expect(
      detectVanishingLabel({
        before: empty('', [text('City')]),
        after: typed(),
        otherName: true,
      }),
    ).toEqual({ kind: 'label', lost: ['City'] });
  });

  it('reports a placeholder that is the only visible label of a field named elsewhere', () => {
    expect(
      detectVanishingLabel({ before: empty('Postcode'), after: typed(), otherName: true }),
    ).toEqual({ kind: 'placeholder', lost: ['Postcode'] });
  });

  it('leaves a field named only by its placeholder to at/placeholder-only-label', () => {
    expect(
      detectVanishingLabel({ before: empty('Postcode'), after: typed(), otherName: false }),
    ).toBeUndefined();
  });

  it('does not report a floating label that moves above the field and stays visible', () => {
    expect(
      detectVanishingLabel({
        before: empty('', [text('Full name')]),
        after: typed([text('Full name')]),
        otherName: true,
      }),
    ).toBeUndefined();
  });

  it('does not report when other visible text next to the field still identifies it', () => {
    expect(
      detectVanishingLabel({
        before: empty('Email', [text('Your email', 'nearby')]),
        after: typed([text('Your email', 'nearby')]),
        otherName: true,
      }),
    ).toBeUndefined();
  });

  it('counts a button that names the field purpose (G167), not one that only names an action', () => {
    expect(
      detectVanishingLabel({
        before: empty('Search gifts', [text('Find', 'button')]),
        after: typed([text('Find', 'button')]),
        otherName: true,
      }),
    ).toBeUndefined();
    expect(
      detectVanishingLabel({
        before: empty('Email', [text('Subscribe', 'button')]),
        after: typed([text('Subscribe', 'button')]),
        otherName: true,
      }),
    ).toEqual({ kind: 'placeholder', lost: ['Email'] });
  });

  it('does not judge when typing did not leave a value, or the field was already filled', () => {
    expect(
      detectVanishingLabel({
        before: empty('', [text('City')]),
        after: { placeholder: '', texts: [], hasValue: false },
        otherName: true,
      }),
    ).toBeUndefined();
    expect(
      detectVanishingLabel({
        before: { placeholder: '', texts: [text('City')], hasValue: true },
        after: typed(),
        otherName: true,
      }),
    ).toBeUndefined();
  });

  it('does not report a field that showed nothing before typing', () => {
    expect(
      detectVanishingLabel({ before: empty(''), after: typed(), otherName: true }),
    ).toBeUndefined();
  });

  it('reads purpose words in button text', () => {
    expect(namesFieldPurpose('Search')).toBe(true);
    expect(namesFieldPurpose('Apply code')).toBe(true);
    expect(namesFieldPurpose('Track my order')).toBe(true);
    expect(namesFieldPurpose('Go')).toBe(false);
    expect(namesFieldPurpose('Subscribe')).toBe(false);
    expect(identifying(empty('', [text('Go', 'button'), text(' ', 'nearby')]))).toEqual([]);
  });

  it('handles a long adversarial button text quickly', () => {
    const start = Date.now();
    expect(namesFieldPurpose(`apply ${'a '.repeat(50_000)}!`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(200);
  });
});
