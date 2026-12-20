import type { ItemStyle } from '../lib/color-cues.js';
import {
  detectRequiredColorOnly,
  hasMarkerText,
  requiredColorOnlyRule,
  type RequiredLabel,
} from './required-color-only.js';

function look(over: Partial<ItemStyle> = {}): ItemStyle {
  return {
    color: 'rgb(26, 26, 26)',
    background: 'rgb(255, 255, 255)',
    fontWeight: 400,
    fontStyle: 'normal',
    fontSize: 16,
    fontFamily: 'system-ui, sans-serif',
    textTransform: 'none',
    decorated: false,
    borders: [0, 0, 0, 0],
    borderColors: ['', '', '', ''],
    outline: 0,
    shadow: '',
    backgroundImage: false,
    marker: '',
    icons: 0,
    opacity: 1,
    height: 0,
    ...over,
  };
}

const red = look({ color: 'rgb(179, 38, 30)' });

function label(name: string, required: boolean, over: Partial<RequiredLabel> = {}): RequiredLabel {
  return {
    selector: `#${name.toLowerCase().replace(/ /g, '-')}`,
    name,
    required,
    invalid: false,
    text: name,
    style: required ? red : look(),
    ...over,
  };
}

const form = [
  label('Full name', true),
  label('Email address', true),
  label('Phone number', false),
  label('Company', false),
];

describe('states/required-color-only', () => {
  it('has rule metadata', () => {
    expect(requiredColorOnlyRule.id).toBe('states/required-color-only');
    expect(requiredColorOnlyRule.wcag).toEqual(['1.4.1']);
  });

  it('reports required labels that are only red (F81)', () => {
    const hits = detectRequiredColorOnly(form);
    expect(hits.map((h) => h.name)).toEqual(['Full name', 'Email address']);
    expect(hits[0]!.channels).toEqual(['text']);
    expect(hits[0]!.color).toBe('rgb(179, 38, 30)');
    expect(hits[0]!.referenceColor).toBe('rgb(26, 26, 26)');
  });

  it('reads asterisks and words as markers', () => {
    expect(hasMarkerText('Full name *')).toBe(true);
    expect(hasMarkerText('Full name (required)')).toBe(true);
    expect(hasMarkerText('Phone (optional)')).toBe(true);
    expect(hasMarkerText('Full name')).toBe(false);
  });

  it('does not report a required label with an asterisk or "required" text', () => {
    expect(
      detectRequiredColorOnly([
        label('Full name', true, { text: 'Full name *' }),
        label('Email address', true, { text: 'Email address (required)' }),
        label('Phone number', false),
      ]),
    ).toEqual([]);
  });

  it('does not report when the optional fields say "optional"', () => {
    expect(
      detectRequiredColorOnly([
        label('Full name', true),
        label('Phone number', false, { text: 'Phone number (optional)' }),
      ]),
    ).toEqual([]);
  });

  it('does not report a red label that is also bold or has an icon', () => {
    expect(
      detectRequiredColorOnly([
        label('Full name', true, { style: { ...red, fontWeight: 700 } }),
        label('Phone number', false),
      ]),
    ).toEqual([]);
    expect(
      detectRequiredColorOnly([
        label('Full name', true, { style: { ...red, icons: 1 } }),
        label('Phone number', false),
      ]),
    ).toEqual([]);
  });

  it('does not report forms with no optional field, grey-only differences or error labels', () => {
    expect(detectRequiredColorOnly([label('Name', true), label('Email', true)])).toEqual([]);
    expect(
      detectRequiredColorOnly([
        label('Name', true, { style: look({ color: 'rgb(0, 0, 0)' }) }),
        label('Phone', false, { style: look({ color: 'rgb(90, 90, 90)' }) }),
      ]),
    ).toEqual([]);
    expect(
      detectRequiredColorOnly([label('Name', true, { invalid: true }), label('Phone', false)]),
    ).toEqual([]);
  });

  it('does not report when the colour is not what marks required fields', () => {
    // One red required label among three plain required labels: something else is going on.
    expect(
      detectRequiredColorOnly([
        label('Name', true),
        label('Email', true, { style: look() }),
        label('Street', true, { style: look() }),
        label('Town', true, { style: look() }),
        label('Phone', false),
      ]),
    ).toEqual([]);
  });
});
