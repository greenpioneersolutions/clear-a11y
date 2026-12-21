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

  it("reads the marker words of the label's language (#200)", () => {
    expect(hasMarkerText('Nom (obligatoire)', 'fr')).toBe(true);
    expect(hasMarkerText('Téléphone (facultatif)', 'fr-CA')).toBe(true);
    expect(hasMarkerText('Name (Pflichtfeld)', 'de')).toBe(true);
    expect(hasMarkerText('Telefon (freiwillig)', 'de-AT')).toBe(true);
    expect(hasMarkerText('E-Mail (erforderlich)', 'de')).toBe(true);
    expect(hasMarkerText('Nombre (obligatorio)', 'es')).toBe(true);
    expect(hasMarkerText('Teléfono (opcional)', 'es')).toBe(true);
    expect(hasMarkerText('Naam (verplicht)', 'nl')).toBe(true);
    expect(hasMarkerText('Telefoon (optioneel)', 'nl')).toBe(true);
    expect(hasMarkerText('Nome (obbligatorio)', 'it')).toBe(true);
    expect(hasMarkerText('Telefono (facoltativo)', 'it')).toBe(true);
    expect(hasMarkerText('Nome (obrigatório)', 'pt-BR')).toBe(true);
    expect(hasMarkerText('Telefone (opcional)', 'pt')).toBe(true);
    expect(hasMarkerText('Imię (wymagane)', 'pl')).toBe(true);
    expect(hasMarkerText('Telefon (opcjonalne)', 'pl')).toBe(true);
    // English words count in every language; another language's words only in that language.
    expect(hasMarkerText('Name (required)', 'de')).toBe(true);
    expect(hasMarkerText('Name (Pflichtfeld)', 'en')).toBe(false);
    expect(hasMarkerText('Imię (wymagane)', 'fr')).toBe(false);
    // With no lang, every list counts: a marker word only ever stops a report.
    expect(hasMarkerText('Imię (wymagane)')).toBe(true);
    expect(hasMarkerText('Nom', 'fr')).toBe(false);
  });

  it('does not count a word that only contains a marker word', () => {
    // "nieobowiązkowe" (optional) is not "obowiązkowe" (required), but both are markers.
    expect(hasMarkerText('Telefon (nieobowiązkowe)', 'pl')).toBe(true);
    expect(hasMarkerText('Pflichtfeldnummer', 'de')).toBe(false);
    expect(hasMarkerText('Optionalität', 'de')).toBe(false);
  });

  it('does not report a German form whose labels say "Pflichtfeld" (#200)', () => {
    const de = { lang: 'de' };
    expect(
      detectRequiredColorOnly([
        label('Vollständiger Name', true, { ...de, text: 'Vollständiger Name (Pflichtfeld)' }),
        label('E-Mail-Adresse', true, { ...de, text: 'E-Mail-Adresse (Pflichtfeld)' }),
        label('Telefonnummer', false, de),
        label('Firma', false, de),
      ]),
    ).toEqual([]);
    // The same words with no marker are still reported in German.
    const hits = detectRequiredColorOnly([
      label('Vollständiger Name', true, de),
      label('E-Mail-Adresse', true, de),
      label('Telefonnummer', false, de),
      label('Firma', false, de),
    ]);
    expect(hits.map((h) => h.name)).toEqual(['Vollständiger Name', 'E-Mail-Adresse']);
  });

  it('does not report a French form whose optional fields say "facultatif"', () => {
    expect(
      detectRequiredColorOnly([
        label('Nom', true, { lang: 'fr' }),
        label('Téléphone', false, { lang: 'fr', text: 'Téléphone (facultatif)' }),
      ]),
    ).toEqual([]);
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
