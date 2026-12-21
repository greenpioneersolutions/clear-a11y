import {
  isValidLanguageTag,
  judgeHtmlLang,
  problemMessage,
  suggestedLang,
  suggestLanguageTag,
  writtenLang,
} from './html-lang.js';

describe('isValidLanguageTag', () => {
  it.each(['en', 'EN', 'en-US', 'en-us', 'pt-BR', 'zh-Hant-TW', 'sr-Latn', 'es-419', 'yue', 'und'])(
    'accepts %s',
    (tag) => expect(isValidLanguageTag(tag)).toBe(true),
  );

  it.each(['', ' ', 'en_US', 'english', 'xx', 'en-', '-en', 'e', 'en--us', 'x-klingon'])(
    'rejects %j',
    (tag) => expect(isValidLanguageTag(tag)).toBe(false),
  );
});

describe('suggestLanguageTag', () => {
  it('replaces underscores and names the code for a language name', () => {
    expect(suggestLanguageTag('en_US')).toBe('en-US');
    expect(suggestLanguageTag('pt_br')).toBe('pt-BR');
    expect(suggestLanguageTag('English')).toBe('en');
    expect(suggestLanguageTag('Deutsch')).toBe('de');
    expect(suggestLanguageTag('french')).toBe('fr');
    expect(suggestLanguageTag('Hebrew')).toBe('he');
  });

  it('has no suggestion for values it can’t place', () => {
    expect(suggestLanguageTag('xx')).toBeUndefined();
    expect(suggestLanguageTag('en-')).toBeUndefined();
    expect(suggestLanguageTag('')).toBeUndefined();
  });
});

describe('judgeHtmlLang', () => {
  it('reports a missing lang only when every attribute is visible', () => {
    expect(judgeHtmlLang({ lang: undefined, dynamic: false })).toEqual({ kind: 'missing' });
    expect(judgeHtmlLang({ lang: undefined, dynamic: true })).toBeNull();
  });

  it('reports an empty lang', () => {
    expect(judgeHtmlLang({ lang: '', dynamic: false })).toEqual({ kind: 'empty' });
    expect(judgeHtmlLang({ lang: '   ', dynamic: true })).toEqual({ kind: 'empty' });
  });

  it('reports an invalid literal value, with a suggestion when there is one', () => {
    expect(judgeHtmlLang({ lang: 'en_US', dynamic: false })).toEqual({
      kind: 'invalid',
      value: 'en_US',
      suggestion: 'en-US',
    });
    expect(judgeHtmlLang({ lang: 'xx', dynamic: false })).toEqual({ kind: 'invalid', value: 'xx' });
  });

  it('leaves valid, computed and templated values alone', () => {
    for (const lang of ['en', 'fr-CA', ' de '])
      expect(judgeHtmlLang({ lang, dynamic: false }), lang).toBeNull();
    expect(judgeHtmlLang({ lang: null, dynamic: false })).toBeNull();
    for (const lang of [
      '{{ locale }}',
      '<%= lang %>',
      '%LANG%',
      '${lang}',
      '@Model.Lang',
      '{lang}',
    ])
      expect(judgeHtmlLang({ lang, dynamic: false }), lang).toBeNull();
  });

  it('stays fast on a long adversarial value', () => {
    const lang = `${'a_'.repeat(50_000)}!`;
    const started = Date.now();
    expect(judgeHtmlLang({ lang, dynamic: false })).toBeNull();
    expect(judgeHtmlLang({ lang: 'a-'.repeat(50_000), dynamic: false })).toBeNull();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('lint messages', () => {
  it('names the element and the value, and round-trips the suggestion', () => {
    expect(problemMessage({ kind: 'missing' }, 'Html')).toBe(
      "<Html> has no lang attribute, so the page's language is not set.",
    );
    const m = problemMessage({ kind: 'invalid', value: 'en_US', suggestion: 'en-US' }, 'html');
    expect(m).toBe(
      '<html> has lang="en_US", which is not a valid language tag. Suggested: lang="en-US".',
    );
    expect(suggestedLang(m)).toBe('en-US');
    expect(writtenLang(m)).toBe('en_US');
    const bare = problemMessage({ kind: 'invalid', value: 'xx' }, 'html');
    expect(suggestedLang(bare)).toBeUndefined();
    expect(writtenLang(bare)).toBe('xx');
    expect(writtenLang('unrelated')).toBeUndefined();
  });
});
