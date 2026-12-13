import { loadLanguageDetector } from './language-detector.js';

describe('loadLanguageDetector', () => {
  it('loads eld once and reuses it', async () => {
    const a = await loadLanguageDetector();
    const b = await loadLanguageDetector();
    expect(a).toBe(b);
    expect(a.name).toMatch(/^eld 2\.1\.1/);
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
