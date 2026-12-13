import type { LanguageGuess } from '../lib/language-detector.js';
import { stubDetector } from '../../test/stub-detector.js';
import {
  detectPartLanguageMismatch,
  detectPassageLanguageMismatch,
  partLanguageMismatchRule,
} from './part-language-mismatch.js';

const dutch = () => stubDetector({ language: 'nl', scores: { nl: 0.81, fr: 0.4 } });

describe('at/part-language-mismatch', () => {
  it('has rule metadata', () => {
    expect(partLanguageMismatchRule.id).toBe('at/part-language-mismatch');
    expect(partLanguageMismatchRule.wcag).toEqual(['3.1.2']);
    expect(partLanguageMismatchRule.tier).toBe('likely');
  });

  describe('an element with its own lang', () => {
    it('flags short text whose lang names the wrong language', () => {
      const v = detectPartLanguageMismatch(
        { lang: 'fr', texts: ['"Hij ging met de kippen op stok"'] },
        dutch(),
      );
      expect(v).toMatchObject({ declared: 'fr', detected: 'nl', tier: 'needs-review' });
    });

    it('reads all the text the lang covers as one piece, image names included', () => {
      const d = stubDetector({ scores: { en: 0.75, fr: 0.5 } });
      const v = detectPartLanguageMismatch({ lang: 'fr', texts: ['Fireworks over Paris'] }, d);
      expect(v).toMatchObject({ detected: 'en', declared: 'fr' });
      detectPartLanguageMismatch({ lang: 'fr', texts: ['One line.', 'Another line.'] }, d);
      expect(d.seen.at(-1)).toBe('One line. Another line.');
    });

    it('does not flag the correct pattern', () => {
      expect(
        detectPartLanguageMismatch(
          { lang: 'nl', texts: ['Hij ging met de kippen op stok'] },
          dutch(),
        ),
      ).toBeNull();
    });
  });

  describe('a passage that inherits its language', () => {
    it('needs 40 letters', () => {
      const short = { text: 'Hij ging met de kippen op stok', lang: 'en', kind: 'text' as const };
      expect(detectPassageLanguageMismatch(short, dutch())).toBeNull();
      const long = {
        text: 'Un séjour merveilleux, le personnel était très accueillant et le petit-déjeuner délicieux.',
        lang: 'en',
        kind: 'text' as const,
      };
      const v = detectPassageLanguageMismatch(
        long,
        stubDetector({ language: 'fr', scores: { fr: 0.8, en: 0.3 } }),
      );
      expect(v).toMatchObject({ detected: 'fr', declared: 'en', tier: 'likely' });
    });

    it('judges a quoted phrase when the passage around it matches', () => {
      const text = 'Mother, he’s asking you to go. He’s saying, "Allons, Madame plaisante!"';
      const d = stubDetector();
      d.detect = (t): LanguageGuess => {
        d.seen.push(t);
        return t.startsWith('Allons')
          ? { language: 'fr', scores: { fr: 0.74, en: 0.35 }, reliable: true }
          : { language: 'en', scores: { en: 0.8 }, reliable: true };
      };
      const v = detectPassageLanguageMismatch({ text, lang: 'en', kind: 'text' }, d);
      expect(v).toMatchObject({
        detected: 'fr',
        tier: 'needs-review',
        phrase: 'Allons, Madame plaisante!',
      });
    });

    it('does not judge quotes in passages too short to judge as a whole', () => {
      const d = stubDetector({ language: 'fr', scores: { fr: 0.8 } });
      expect(
        detectPassageLanguageMismatch(
          { text: '"Pain au chocolat aux amandes"', lang: 'en', kind: 'text' },
          d,
        ),
      ).toBeNull();
      expect(d.seen).toEqual([]);
    });
  });
});
