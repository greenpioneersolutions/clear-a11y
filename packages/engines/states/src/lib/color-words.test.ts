import { colorWordsIn } from './color-cues.js';
import {
  COLOR_WORD_LANGUAGES,
  colorWord,
  colorWordLanguage,
  controlNoun,
  instructionVerb,
} from './color-words.js';

describe('colour words in other languages (#200)', () => {
  it('has word lists for English, French, German, Dutch, Spanish, Portuguese and Italian', () => {
    expect([...COLOR_WORD_LANGUAGES].sort()).toEqual(['de', 'en', 'es', 'fr', 'it', 'nl', 'pt']);
  });

  it('reads a lang value as its primary subtag', () => {
    expect(colorWordLanguage('fr-CA')).toBe('fr');
    expect(colorWordLanguage(' DE ')).toBe('de');
    expect(colorWordLanguage('pt_BR')).toBe('pt');
    expect(colorWordLanguage('')).toBe('unknown');
    expect(colorWordLanguage(undefined)).toBe('unknown');
    expect(colorWordLanguage('ja')).toBe('other');
  });

  it.each([
    ['fr', ['rouge', 'verte', 'bleus', 'jaunes', 'orangée', 'violette', 'marron'], 'red'],
    ['de', ['rot', 'grünen', 'blaues', 'gelber', 'orangefarbene', 'lila', 'braunen'], 'red'],
    ['nl', ['rood', 'groene', 'blauwe', 'gele', 'oranje', 'paarse', 'bruine'], 'red'],
    ['es', ['rojas', 'verdes', 'azules', 'amarillo', 'naranja', 'morada', 'marrón'], 'red'],
    ['pt', ['vermelha', 'verdes', 'azuis', 'amarelos', 'laranja', 'roxo', 'castanho'], 'red'],
    ['it', ['rosse', 'verdi', 'blu', 'gialla', 'arancione', 'viola', 'marrone'], 'red'],
  ])('reads the inflected colour words of %s', (lang, forms, first) => {
    const hues = forms.map((w) => colorWord(w, lang)?.[0]);
    expect(hues).toEqual([first, 'green', 'blue', 'yellow', 'orange', 'purple', 'brown']);
  });

  it('keeps the English words on pages in other languages, less their false friends', () => {
    expect(colorWord('green', 'fr')).toEqual(['green']);
    expect(colorWord('red', 'fr')).toEqual(['red']);
    expect(colorWord('red', 'es')).toBeUndefined(); // "la red": the network
    expect(colorWord('red', 'nl')).toBeUndefined(); // "red": rescue
    expect(colorWord('red', 'en')).toEqual(['red']);
  });

  it('reads only English words on pages in languages without a list', () => {
    expect(colorWord('green', 'ja')).toEqual(['green']);
    expect(colorWord('vert', 'ja')).toBeUndefined();
    expect(colorWord('vert', 'en')).toBeUndefined();
  });

  it('reads every list on a page with no language, less words that are common elsewhere', () => {
    expect(colorWord('grün')).toEqual(['green']);
    expect(colorWord('rojo')).toEqual(['red']);
    expect(colorWord('verde')).toEqual(['green']);
    // "rose" and "rot" are English words, "Rosa" a name, "viola" an instrument.
    for (const w of ['rose', 'rot', 'rosa', 'viola', 'lila']) expect(colorWord(w)).toBeUndefined();
    expect(colorWord('rose', 'fr')).toEqual(['pink']);
    expect(colorWord('rot', 'de')).toEqual(['red']);
  });

  it('merges the hues a word has in more than one language', () => {
    expect(colorWord('turquoise', 'fr')).toEqual(['blue', 'green']);
    expect(colorWord('orange', 'de')).toEqual(['orange']);
  });

  it('reads action words and control nouns per language', () => {
    expect(instructionVerb('cliquez', 'fr')).toBe(true);
    expect(instructionVerb('cliquez', 'en')).toBe(false);
    expect(instructionVerb('press', 'de')).toBe(true); // English stays on
    expect(controlNoun('schaltfläche', 'de')).toBe('button');
    expect(controlNoun('pestaña', 'es')).toBe('tab');
    expect(controlNoun('bouton', 'fr', true)).toBe('button');
    expect(controlNoun('knop', 'nl', true)).toBeUndefined(); // Dutch puts the colour first
    expect(controlNoun('button', undefined, true)).toBeUndefined();
    expect(controlNoun('link', 'pt', true)).toBe('link');
    expect(controlNoun('link', undefined, true)).toBeUndefined();
  });

  it('reads colour words in text in the language given', () => {
    expect([...colorWordsIn('Les champignons verts sont bons, les rouges mortels.', 'fr')]).toEqual(
      ['green', 'red'],
    );
    expect(colorWordsIn('Die grünen Pilze', 'en').size).toBe(0);
    expect([...colorWordsIn('Die grünen Pilze')]).toEqual(['green']);
    expect([...colorWordsIn('Die gru\u0308nen Pilze', 'de')]).toEqual(['green']); // decomposed ü
  });

  it('reads long adversarial text in any language quickly and only up to its limit', () => {
    const long = `${'grünen '.repeat(50_000)}`;
    const start = Date.now();
    expect([...colorWordsIn(long, 'de')]).toEqual(['green']);
    expect(colorWordsIn(`${'ü'.repeat(100_000)} rot`, 'de').size).toBe(0);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
