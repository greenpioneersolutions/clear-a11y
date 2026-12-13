import type { LanguageGuess } from '../lib/language-detector.js';
import { stubDetector } from '../../test/stub-detector.js';
import {
  detectPartLanguageMismatch,
  partLanguageMismatchRule,
  type PartSegment,
} from './part-language-mismatch.js';

const seg = (o: Partial<PartSegment> = {}): PartSegment => ({
  text: '"Hij ging met de kippen op stok"',
  lang: 'fr',
  inheritsPage: false,
  kind: 'text',
  ...o,
});
const dutch = () => stubDetector({ language: 'nl', scores: { nl: 0.81, fr: 0.4 } });
const ok = { pageMismatch: false };

describe('at/part-language-mismatch', () => {
  it('has rule metadata', () => {
    expect(partLanguageMismatchRule.id).toBe('at/part-language-mismatch');
    expect(partLanguageMismatchRule.wcag).toEqual(['3.1.2']);
    expect(partLanguageMismatchRule.tier).toBe('likely');
  });

  it('flags a short passage whose own lang names the wrong language', () => {
    expect(detectPartLanguageMismatch(seg(), dutch(), ok)).toMatchObject({
      declared: 'fr',
      detected: 'nl',
      tier: 'needs-review',
    });
  });

  it("flags an image name that isn't in its element's language", () => {
    const v = detectPartLanguageMismatch(
      seg({ text: 'Fireworks over Paris', kind: 'name' }),
      stubDetector({ scores: { en: 0.75, fr: 0.5 } }),
      ok,
    );
    expect(v).toMatchObject({ detected: 'en', declared: 'fr' });
  });

  it('needs 40 letters for a passage that only inherits the page language', () => {
    const short = seg({ text: 'Hij ging met de kippen op stok', lang: 'en', inheritsPage: true });
    expect(detectPartLanguageMismatch(short, dutch(), ok)).toBeNull();
    const long = seg({
      text: 'Un séjour merveilleux, le personnel était très accueillant et le petit-déjeuner délicieux.',
      lang: 'en',
      inheritsPage: true,
    });
    const v = detectPartLanguageMismatch(
      long,
      stubDetector({ language: 'fr', scores: { fr: 0.8, en: 0.3 } }),
      ok,
    );
    expect(v).toMatchObject({ detected: 'fr', declared: 'en', tier: 'likely' });
  });

  it('leaves passages that inherit a mismatched page language to the page rule', () => {
    const long = seg({ text: 'x'.repeat(80), lang: 'en', inheritsPage: true });
    expect(detectPartLanguageMismatch(long, dutch(), { pageMismatch: true })).toBeNull();
  });

  it('judges a quoted phrase when the passage around it matches', () => {
    const text = 'Mother, he’s asking you to go. He’s saying, "Allons, Madame plaisante!"';
    let call = 0;
    const d = stubDetector();
    d.detect = (t): LanguageGuess => {
      d.seen.push(t);
      return call++ === 0
        ? { language: 'en', scores: { en: 0.8 }, reliable: true }
        : { language: 'fr', scores: { fr: 0.74, en: 0.35 }, reliable: true };
    };
    const v = detectPartLanguageMismatch(seg({ text, lang: 'en', inheritsPage: true }), d, ok);
    expect(v).toMatchObject({
      detected: 'fr',
      tier: 'needs-review',
      phrase: 'Allons, Madame plaisante!',
    });
  });

  it('does not flag the correct pattern', () => {
    expect(detectPartLanguageMismatch(seg({ lang: 'nl' }), dutch(), ok)).toBeNull();
  });
});
