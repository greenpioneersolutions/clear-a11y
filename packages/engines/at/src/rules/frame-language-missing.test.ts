import type { LanguageDetector, LanguageGuess } from '../lib/language-detector.js';
import { loadLanguageDetector } from '../lib/language-detector.js';
import {
  detectFrameLanguageMissing,
  frameLanguageMissingRule,
  frameLangToSuggest,
  MIN_FRAME_LETTERS,
  suggestFrameLanguage,
  type FrameLanguageInput,
} from './frame-language-missing.js';

const HOURS = 'Opening hours Open every weekday from nine in the morning until six in the evening.';

const frame = (over: Partial<FrameLanguageInput> = {}): FrameLanguageInput => ({
  htmlLang: null,
  xmlLang: null,
  bodyLang: null,
  text: HOURS,
  visible: true,
  htmlRoot: true,
  ...over,
});

/** A detector that always gives `guess`, and counts how often it is asked. */
function fakeDetector(guess: LanguageGuess): LanguageDetector & { calls: number } {
  const d = {
    name: 'fake',
    languages: new Set(['en', 'es', 'nl']),
    calls: 0,
    detect: () => {
      d.calls++;
      return guess;
    },
  };
  return d;
}

describe('at/frame-language-missing', () => {
  it('has rule metadata', () => {
    expect(frameLanguageMissingRule.id).toBe('at/frame-language-missing');
    expect(frameLanguageMissingRule.wcag).toEqual(['3.1.1']);
    // ACT b5c3f8 leaves framed documents out, and WCAG counts a frame as part of the page around
    // it, so a person decides: never a violation.
    expect(frameLanguageMissingRule.tier).toBe('needs-review');
  });

  describe('detectFrameLanguageMissing', () => {
    it('reports a visible frame whose document has text and no lang', () => {
      expect(detectFrameLanguageMissing(frame())).toBe(true);
    });

    it('treats an empty or blank lang as none', () => {
      expect(detectFrameLanguageMissing(frame({ htmlLang: '' }))).toBe(true);
      expect(detectFrameLanguageMissing(frame({ htmlLang: '   ', bodyLang: '' }))).toBe(true);
    });

    it('does not flag the correct pattern: lang on the framed <html>', () => {
      expect(detectFrameLanguageMissing(frame({ htmlLang: 'en' }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ htmlLang: 'es-ES' }))).toBe(false);
    });

    it('counts xml:lang and <body lang>, as the page check does', () => {
      expect(detectFrameLanguageMissing(frame({ xmlLang: 'en' }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ bodyLang: 'en' }))).toBe(false);
    });

    it('leaves a set but invalid lang to the validity rules', () => {
      expect(detectFrameLanguageMissing(frame({ htmlLang: 'english' }))).toBe(false);
    });

    it('skips hidden frames and non-HTML documents', () => {
      expect(detectFrameLanguageMissing(frame({ visible: false }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ htmlRoot: false }))).toBe(false);
    });

    it('skips frames with too little text: empty ad slots, a lone icon, digits', () => {
      expect(detectFrameLanguageMissing(frame({ text: '' }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ text: '★ 4.5' }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ text: '0123456789 0123456789' }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ text: 'a'.repeat(MIN_FRAME_LETTERS - 1) }))).toBe(
        false,
      );
      expect(detectFrameLanguageMissing(frame({ text: 'a'.repeat(MIN_FRAME_LETTERS) }))).toBe(true);
    });

    it('ignores web addresses when counting letters', () => {
      expect(detectFrameLanguageMissing(frame({ text: 'https://example.com/embed/player' }))).toBe(
        false,
      );
    });

    it('stays fast on a long adversarial text', () => {
      expect(detectFrameLanguageMissing(frame({ text: `${' '.repeat(50_000)}x` }))).toBe(false);
      expect(detectFrameLanguageMissing(frame({ text: 'ab '.repeat(20_000) }))).toBe(true);
    });
  });

  describe('suggestFrameLanguage', () => {
    it('suggests the language the detector reliably reads', async () => {
      const d = await loadLanguageDetector();
      expect(suggestFrameLanguage(HOURS, d)).toBe('en');
      expect(
        suggestFrameLanguage(
          'Abrimos de lunes a viernes, desde las nueve de la mañana hasta las seis de la tarde.',
          d,
        ),
      ).toBe('es');
    });

    it('suggests nothing when the detector is unsure', () => {
      const d = fakeDetector({ language: 'en', scores: { en: 1 }, reliable: false });
      expect(suggestFrameLanguage(HOURS, d)).toBeNull();
    });

    it('does not ask the detector about short text or names', () => {
      const d = fakeDetector({ language: 'en', scores: { en: 1 }, reliable: true });
      expect(suggestFrameLanguage('Sign up', d)).toBeNull();
      expect(suggestFrameLanguage('Riverside Bakery Opening Hours', d)).toBeNull();
      expect(d.calls).toBe(0);
    });
  });

  describe('frameLangToSuggest', () => {
    it("prefers the detector's reading when it differs from the page", () => {
      expect(frameLangToSuggest('es', 'en')).toBe('es');
    });

    it("keeps the page's own tag when the reading agrees with it", () => {
      expect(frameLangToSuggest('en', 'en-GB')).toBe('en-GB');
      expect(frameLangToSuggest('da', 'no')).toBe('no');
    });

    it("falls back to the page's lang, or nothing", () => {
      expect(frameLangToSuggest(null, ' fr ')).toBe('fr');
      expect(frameLangToSuggest(null, null)).toBeNull();
      expect(frameLangToSuggest(null, '')).toBeNull();
      expect(frameLangToSuggest('nl', null)).toBe('nl');
    });
  });
});
