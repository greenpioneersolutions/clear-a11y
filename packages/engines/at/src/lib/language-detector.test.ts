import { combineGuesses, loadLanguageDetector, windowsOf } from './language-detector.js';

describe('loadLanguageDetector', () => {
  it('loads eld once and reuses it', async () => {
    const a = await loadLanguageDetector();
    const b = await loadLanguageDetector();
    expect(a).toBe(b);
    expect(a.name).toBe('eld (small database)');
    for (const code of ['en', 'fr', 'nl', 'de', 'es', 'da'])
      expect(a.languages.has(code)).toBe(true);
  });

  it('recognises sentences in common languages, offline', async () => {
    const d = await loadLanguageDetector();
    const cases: Array<[string, string]> = [
      [
        'en',
        'The library is open every weekday from nine in the morning until six in the evening.',
      ],
      [
        'fr',
        'La bibliothèque est ouverte tous les jours de la semaine, de neuf heures à dix-huit heures.',
      ],
      [
        'nl',
        'De bibliotheek is elke werkdag open van negen uur ’s ochtends tot zes uur ’s avonds.',
      ],
      [
        'de',
        'Die Bibliothek ist an jedem Werktag von neun Uhr morgens bis sechs Uhr abends geöffnet.',
      ],
      [
        'es',
        'La biblioteca abre todos los días laborables desde las nueve de la mañana hasta las seis.',
      ],
    ];
    for (const [lang, text] of cases) {
      const guess = d.detect(text);
      expect(guess.language).toBe(lang);
      expect(guess.reliable).toBe(true);
      expect(guess.scores[lang]).toBeGreaterThan(0);
    }
  });
});

describe('long text', () => {
  const de =
    'Die Bibliothek ist an jedem Werktag von neun Uhr morgens bis sechs Uhr abends geöffnet, und am Samstag bis zum Mittag. ';
  const en =
    'We use cookies to make this site work and to understand how you use it. You can accept them all or choose which ones to allow. ';

  it('splits text into windows eld reads in full', () => {
    const windows = windowsOf(de.repeat(10));
    expect(windows.length).toBeGreaterThan(3);
    for (const w of windows) expect(new TextEncoder().encode(w).length).toBeLessThanOrEqual(320);
    expect(windowsOf('短'.repeat(300)).length).toBeGreaterThan(1);
    expect(windowsOf('x '.repeat(5000)).length).toBe(20);
  });

  it('combines windows by letters and needs most of the text to agree', () => {
    const g = (language: string, reliable = true) => ({
      language,
      scores: { [language]: 0.8 },
      reliable,
    });
    expect(
      combineGuesses([
        { guess: g('de'), letters: 300 },
        { guess: g('en'), letters: 100 },
      ]),
    ).toMatchObject({
      language: 'de',
      reliable: true,
    });
    expect(
      combineGuesses([
        { guess: g('de'), letters: 200 },
        { guess: g('en'), letters: 180 },
      ]).reliable,
    ).toBe(false);
    expect(combineGuesses([])).toEqual({ language: '', scores: {}, reliable: false });
  });

  it('judges the whole text, not only its first 350 bytes', async () => {
    const d = await loadLanguageDetector();
    // An English banner first, then mostly German.
    const guess = d.detect(en + en + en + de.repeat(6));
    expect(guess.language).toBe('de');
    expect(guess.reliable).toBe(true);
  });
});
