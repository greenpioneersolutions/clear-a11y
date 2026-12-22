import { generatedContentText, hasWords } from './generated-text.js';

const attrs =
  (map: Record<string, string>) =>
  (name: string): string | null =>
    map[name] ?? null;

describe('generatedContentText (#188)', () => {
  it('reads quoted strings', () => {
    expect(generatedContentText('"New: "', attrs({}))).toBe('New: ');
    expect(generatedContentText("'Sale' ' now'", attrs({}))).toBe('Sale now');
  });

  it('reads attr() values', () => {
    expect(generatedContentText('attr(data-badge) " left"', attrs({ 'data-badge': '3' }))).toBe(
      '3 left',
    );
    expect(generatedContentText('attr(data-missing)', attrs({}))).toBe('');
  });

  it('stops at the alternative text after " / "', () => {
    expect(generatedContentText('"★★★" / "Rated 3 of 5"', attrs({}))).toBe('★★★');
  });

  it('keeps escaped quotes and ignores counters', () => {
    expect(generatedContentText('"Say \\"hi\\""', attrs({}))).toBe('Say "hi"');
    expect(generatedContentText('counter(step) ". "', attrs({}))).toBe('. ');
  });

  it('handles an unterminated string or attr()', () => {
    expect(generatedContentText('"open', attrs({}))).toBe('open');
    expect(generatedContentText('attr(data-x', attrs({ 'data-x': 'x' }))).toBe('');
  });

  it('reads a long adversarial value in linear time', () => {
    const long = `${'"\\'.repeat(50_000)}attr(${'('.repeat(50_000)}`;
    const t = Date.now();
    generatedContentText(long, attrs({}));
    expect(Date.now() - t).toBeLessThan(500);
  });
});

describe('hasWords', () => {
  it('is true for letters or digits in any script', () => {
    expect(hasWords('New')).toBe(true);
    expect(hasWords('3')).toBe(true);
    expect(hasWords('新着')).toBe(true);
  });

  it('is false for symbols, punctuation and spaces', () => {
    expect(hasWords(' * ')).toBe(false);
    expect(hasWords('→')).toBe(false);
    expect(hasWords('\uf007')).toBe(false);
    expect(hasWords('\u00a0')).toBe(false);
  });
});
