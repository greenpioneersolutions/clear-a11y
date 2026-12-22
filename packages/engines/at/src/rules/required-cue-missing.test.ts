import {
  findRequiredCueGaps,
  requiredCueMissingRule,
  type RequiredCueForm,
  type RequiredCueUnit,
} from './required-cue-missing.js';

const field = (visibleLabel: string, required: boolean): RequiredCueUnit => ({
  visibleLabel,
  required,
  fillable: true,
});
const form = (units: RequiredCueUnit[], extra: Partial<RequiredCueForm> = {}): RequiredCueForm => ({
  units,
  allRequiredNote: false,
  asteriskExplained: false,
  ...extra,
});

describe('at/required-cue-missing', () => {
  it('has rule metadata', () => {
    expect(requiredCueMissingRule.id).toBe('at/required-cue-missing');
    expect(requiredCueMissingRule.wcag).toEqual(['3.3.2']);
    expect(requiredCueMissingRule.tier).toBe('needs-review');
  });

  it('finds a required field with no cue among optional fields nobody marks', () => {
    expect(findRequiredCueGaps(form([field('Full name', true), field('Company', false)]))).toEqual([
      { index: 0, reason: 'no-cue' },
    ]);
  });

  it('finds a required field left unmarked where the others carry a cue', () => {
    expect(
      findRequiredCueGaps(
        form([field('Full name *', true), field('Email', true)], { asteriskExplained: true }),
      ),
    ).toEqual([{ index: 1, reason: 'no-cue' }]);
  });

  it('finds an asterisk nobody explains, once per form', () => {
    expect(findRequiredCueGaps(form([field('Full name *', true), field('Email *', true)]))).toEqual(
      [{ index: 0, reason: 'asterisk-unexplained', count: 2 }],
    );
  });

  it('accepts the GOV.UK pattern: every field required, optional ones marked', () => {
    expect(findRequiredCueGaps(form([field('Full name', true), field('Email', true)]))).toEqual([]);
    expect(
      findRequiredCueGaps(form([field('Full name', true), field('Phone (optional)', false)])),
    ).toEqual([]);
  });

  it('accepts a note that all fields are required', () => {
    expect(
      findRequiredCueGaps(
        form([field('Full name', true), field('Company', false)], { allRequiredNote: true }),
      ),
    ).toEqual([]);
  });

  it('accepts explained asterisks and marked fields', () => {
    expect(
      findRequiredCueGaps(
        form([field('Full name *', true), field('Company', false)], { asteriskExplained: true }),
      ),
    ).toEqual([]);
    expect(
      findRequiredCueGaps(form([field('Full name (required)', true), field('Company', false)])),
    ).toEqual([]);
  });

  it('does not count a lone checkbox as an unmarked optional field', () => {
    const remember: RequiredCueUnit = {
      visibleLabel: 'Remember me',
      required: false,
      fillable: false,
    };
    expect(
      findRequiredCueGaps(form([field('Email', true), field('Password', true), remember])),
    ).toEqual([]);
  });

  it('leaves single-field forms alone', () => {
    expect(findRequiredCueGaps(form([field('Email *', true)]))).toEqual([]);
  });

  it('treats a note that names the colour of required fields as the instruction', () => {
    // states/required-color-only.html: "Fields in red must be filled in." above red labels.
    const units = [
      field('Full name', true),
      field('Email address', true),
      field('Phone number', false),
      field('Company', false),
    ];
    expect(findRequiredCueGaps(form(units, { colourNote: true }))).toEqual([]);
    expect(findRequiredCueGaps(form(units)).map((g) => g.index)).toEqual([0, 1]);
    // The note says nothing about asterisks.
    expect(
      findRequiredCueGaps(
        form([field('Full name *', true), field('Email', true)], { colourNote: true }),
      ),
    ).toEqual([{ index: 0, reason: 'asterisk-unexplained', count: 1 }]);
  });
});
