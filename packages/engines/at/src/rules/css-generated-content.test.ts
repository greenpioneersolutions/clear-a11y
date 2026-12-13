import { cssContentText, cssGeneratedContentRule, parseContent } from './css-generated-content.js';

const text = (content: string, fontFamily = 'system-ui, sans-serif') =>
  cssContentText({ content, fontFamily });

describe('at/css-generated-content', () => {
  it('has rule metadata', () => {
    expect(cssGeneratedContentRule.id).toBe('at/css-generated-content');
    expect(cssGeneratedContentRule.wcag).toEqual(['1.3.1']);
    expect(cssGeneratedContentRule.tier).toBe('needs-review');
  });

  it('parses quoted strings, escapes and alternative text', () => {
    expect(parseContent('"Pizza"')).toEqual({ text: 'Pizza', alt: null });
    expect(parseContent('"Step " counter(step) ": "')).toEqual({ text: 'Step : ', alt: null });
    expect(parseContent('"★" / ""')).toEqual({ text: '★', alt: '' });
    expect(parseContent('"\\f007"')).toEqual({ text: '\uf007', alt: null });
    expect(parseContent('"say \\"hi\\""')).toEqual({ text: 'say "hi"', alt: null });
    expect(() => parseContent('"\\110000"')).not.toThrow();
  });

  it('returns the words inserted', () => {
    expect(text('"Pizza"')).toBe('Pizza');
    expect(text('" (opens in a new tab)"')).toBe('(opens in a new tab)');
    expect(text('"New"')).toBe('New');
  });

  it('ignores no content, empty strings and spaces', () => {
    expect(text('none')).toBeNull();
    expect(text('normal')).toBeNull();
    expect(text('""')).toBeNull();
    expect(text('" "')).toBeNull();
    expect(text('open-quote')).toBeNull();
    expect(text('counter(item)')).toBeNull();
    expect(text('url("arrow.svg")')).toBeNull();
  });

  it('ignores separators, bullets, arrows and stars', () => {
    for (const c of ['"/"', '"›"', '"•"', '"→"', '"*"', '"|"', '": "', '"×"', '"—"'])
      expect(text(c)).toBeNull();
  });

  it('ignores a single letter or digit', () => {
    expect(text('"i"')).toBeNull();
    expect(text('"1"')).toBeNull();
  });

  it('ignores icon fonts and private-use characters', () => {
    expect(text('"\\f007"')).toBeNull();
    expect(text('"home"', '"Material Icons"')).toBeNull();
    expect(text('"x"', 'FontAwesome')).toBeNull();
  });

  it('ignores content marked decorative with an empty alternative', () => {
    expect(text('"Sale" / ""')).toBeNull();
    expect(text('"Sale" / "On sale"')).toBe('Sale');
  });
});
