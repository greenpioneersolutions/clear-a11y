import { stubDetector } from '../../test/stub-detector.js';
import { detectPageLanguageMismatch, pageLanguageMismatchRule } from './page-language-mismatch.js';

describe('at/page-language-mismatch', () => {
  it('has rule metadata', () => {
    expect(pageLanguageMismatchRule.id).toBe('at/page-language-mismatch');
    expect(pageLanguageMismatchRule.wcag).toEqual(['3.1.1']);
    expect(pageLanguageMismatchRule.tier).toBe('likely');
  });

  it('judges all the text that inherits the page language as one piece', () => {
    const d = stubDetector();
    const v = detectPageLanguageMismatch(
      { lang: 'fr', texts: ['Opening hours', 'The library is open every weekday.'] },
      d,
    );
    expect(d.seen).toEqual(['Opening hours The library is open every weekday.']);
    expect(v).toMatchObject({ declared: 'fr', detected: 'en', tier: 'needs-review' });
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectPageLanguageMismatch(
        { lang: 'en', texts: ['The library is open every weekday from nine until six.'] },
        stubDetector(),
      ),
    ).toBeNull();
  });

  it('skips a page with no lang or no text', () => {
    expect(
      detectPageLanguageMismatch({ lang: null, texts: ['Some text here'] }, stubDetector()),
    ).toBeNull();
    expect(detectPageLanguageMismatch({ lang: 'fr', texts: [] }, stubDetector())).toBeNull();
  });
});
