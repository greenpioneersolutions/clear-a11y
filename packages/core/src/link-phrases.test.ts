import {
  GENERIC_LINK_PHRASES,
  LINK_PHRASE_LANGUAGES,
  allGenericLinkPhrases,
  genericLinkPhrases,
  isGenericLinkText,
  linkPhraseKey,
  normalizeLinkText,
  primaryLanguageSubtag,
} from './link-phrases.js';

describe('GENERIC_LINK_PHRASES', () => {
  it('has English, Spanish, French and German lists', () => {
    expect(LINK_PHRASE_LANGUAGES).toEqual(expect.arrayContaining(['en', 'es', 'fr', 'de']));
  });

  it('keeps the 18 English phrases the runtime rules used before the move', () => {
    expect(GENERIC_LINK_PHRASES['en']).toHaveLength(18);
    expect(GENERIC_LINK_PHRASES['en']).toEqual(
      expect.arrayContaining(['click here', 'read more', 'more', 'details', 'find out more']),
    );
  });

  it('writes every phrase in lower case, trimmed, with no duplicates in a language', () => {
    for (const phrases of Object.values(GENERIC_LINK_PHRASES)) {
      for (const p of phrases) expect(p).toBe(p.toLowerCase().trim());
      expect(new Set(phrases).size).toBe(phrases.length);
    }
  });
});

describe('normalizeLinkText', () => {
  it('lower-cases, turns punctuation and space runs into one space, and trims', () => {
    expect(normalizeLinkText('  Read   more…  ')).toBe('read more');
    expect(normalizeLinkText('Plus d’infos !')).toBe('plus d infos');
    expect(normalizeLinkText('»')).toBe('');
  });

  it('keeps accents and letters in any script', () => {
    expect(normalizeLinkText('Leer más')).toBe('leer más');
    expect(normalizeLinkText('Weiterlesen ›')).toBe('weiterlesen');
    expect(normalizeLinkText('続きを読む')).toBe('続きを読む');
  });

  it('stays fast on a long adversarial string', () => {
    const evil = `${'a!'.repeat(100_000)}${' '.repeat(100_000)}${'\u0301'.repeat(50_000)}x`;
    const start = performance.now();
    const out = normalizeLinkText(evil);
    const key = linkPhraseKey(evil);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(out.startsWith('a a a')).toBe(true);
    expect(key.endsWith('a x')).toBe(true);
  });
});

describe('linkPhraseKey', () => {
  it('folds accents, so unaccented and decomposed spellings match', () => {
    expect(linkPhraseKey('LEER MÁS')).toBe('leer mas');
    expect(linkPhraseKey('Leer mas')).toBe('leer mas');
    expect(linkPhraseKey('Leer ma\u0301s')).toBe('leer mas');
    expect(linkPhraseKey('Plus de détails…')).toBe('plus de details');
  });

  it('folds compatibility characters such as full-width letters', () => {
    expect(linkPhraseKey('Ｒｅａｄ ｍｏｒｅ')).toBe('read more');
  });
});

describe('primaryLanguageSubtag', () => {
  it.each([
    ['es', 'es'],
    ['es-MX', 'es'],
    ['FR_ca', 'fr'],
    [' de-DE-1996 ', 'de'],
    ['', ''],
    [null, ''],
    [undefined, ''],
  ])('%s gives %s', (lang, expected) => {
    expect(primaryLanguageSubtag(lang)).toBe(expected);
  });

  it('stays fast on a long value with no separator', () => {
    const start = performance.now();
    expect(primaryLanguageSubtag('x'.repeat(200_000))).toHaveLength(200_000);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('isGenericLinkText', () => {
  it('finds English phrases with or without a language', () => {
    expect(isGenericLinkText('Click here')).toBe(true);
    expect(isGenericLinkText('Read more…')).toBe(true);
    expect(isGenericLinkText('Read more', 'fr')).toBe(true);
    expect(isGenericLinkText('Read the accessibility statement')).toBe(false);
    expect(isGenericLinkText('')).toBe(false);
    expect(isGenericLinkText('→')).toBe(false);
  });

  it.each([
    ['Leer más', 'es'],
    ['Leer mas', 'es-ES'],
    ['Haga clic aquí', 'es'],
    ['Más información', 'es-419'],
    ['En savoir plus', 'fr'],
    ['Lire la suite…', 'fr-CA'],
    ["Plus d'infos", 'fr'],
    ['Plus d’infos', 'fr'],
    ['Hier klicken', 'de'],
    ['Weiterlesen', 'de-AT'],
    ['Mehr erfahren', 'de'],
  ])('finds %s in %s', (text, lang) => {
    expect(isGenericLinkText(text, lang)).toBe(true);
  });

  it('uses another language only when the element is in it', () => {
    expect(isGenericLinkText('Leer más')).toBe(false);
    expect(isGenericLinkText('Leer más', 'en')).toBe(false);
    expect(isGenericLinkText('Leer más', 'fr')).toBe(false);
    // "Hier" is German for "here" and French for "yesterday".
    expect(isGenericLinkText('Hier', 'de')).toBe(true);
    expect(isGenericLinkText('Hier', 'fr')).toBe(false);
    expect(isGenericLinkText('Hier', '')).toBe(false);
  });

  it('falls back to English for a language with no list', () => {
    expect(isGenericLinkText('Read more', 'nl')).toBe(true);
    expect(isGenericLinkText('Lees meer', 'nl')).toBe(false);
  });

  it('leaves specific link text alone in every language', () => {
    expect(isGenericLinkText('Leer el informe anual 2025', 'es')).toBe(false);
    expect(isGenericLinkText('En savoir plus sur nos horaires', 'fr')).toBe(false);
    expect(isGenericLinkText('Mehr über die Öffnungszeiten', 'de')).toBe(false);
  });
});

describe('genericLinkPhrases', () => {
  it('returns English keys for an unknown language and the language plus English otherwise', () => {
    const en = genericLinkPhrases();
    const es = genericLinkPhrases('es');
    expect(en.has('read more')).toBe(true);
    expect(en.has('leer mas')).toBe(false);
    expect(es.has('leer mas')).toBe(true);
    expect(es.has('read more')).toBe(true);
  });
});

describe('allGenericLinkPhrases', () => {
  it('lists every language as written, once each', () => {
    const all = allGenericLinkPhrases();
    expect(all).toEqual(
      expect.arrayContaining(['read more', 'leer más', 'en savoir plus', 'hier klicken']),
    );
    expect(all).toContain("plus d'infos");
    expect(new Set(all).size).toBe(all.length);
  });
});
