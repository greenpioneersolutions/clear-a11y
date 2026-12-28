import type { GlyphContrast } from '../lib/pixels.js';
import {
  detectSymbolContrast,
  hasGraphicSymbol,
  isIconLetter,
  isSymbolOnlyText,
  symbolContrastRule,
  symbolMeetsContrast,
} from './symbol-contrast.js';

const glyphs = (median: number, p10 = median, samples = 60): GlyphContrast => ({
  samples,
  median,
  p10,
  worst: p10,
});

describe('visual/symbol-contrast', () => {
  it('has rule metadata', () => {
    expect(symbolContrastRule.id).toBe('visual/symbol-contrast');
    expect(symbolContrastRule.wcag).toEqual(['1.4.11']);
    expect(symbolContrastRule.tier).toBe('likely');
  });

  describe('isSymbolOnlyText', () => {
    it.each(['→', ' ✓ ', '×', '▾', '★★★★☆', '+', '|', '…', '»', '←→'])('is true for %j', (t) =>
      expect(isSymbolOnlyText(t)).toBe(true),
    );

    it.each(['', '   ', 'Next →', 'A', '1', '→1', 'ж', '日', '٣', '✅', '⚠️', '→→→→→→→→→'])(
      'is false for %j',
      (t) => expect(isSymbolOnlyText(t)).toBe(false),
    );

    it('returns quickly on a long adversarial string', () => {
      const long = '→'.repeat(100_000);
      const t0 = Date.now();
      expect(isSymbolOnlyText(long)).toBe(false);
      expect(isSymbolOnlyText(` ${' '.repeat(100_000)}→`)).toBe(true);
      expect(Date.now() - t0).toBeLessThan(500);
    });
  });

  describe('hasGraphicSymbol', () => {
    it.each(['→', '✓', '×', '★', '+', '▾'])('is true for %j', (t) =>
      expect(hasGraphicSymbol(t)).toBe(true),
    );
    it.each(['|', '·', '…', '»', '¦', '/'])('is false for separator %j', (t) =>
      expect(hasGraphicSymbol(t)).toBe(false),
    );
  });

  describe('isIconLetter (ACT afw4f7 Passed Example 7)', () => {
    it.each([
      ['X', 'Close'],
      [' x ', 'Close dialog'],
      ['X', 'Dismiss: your basket was saved'],
      ['i', 'More about delivery costs'],
      ['ж', 'Закрыть'],
    ])('is true for %j named %j', (text, name) => expect(isIconLetter(text, name)).toBe(true));

    it.each([
      // A digit is text: page "2" named "Page 2" says something in human language.
      ['2', 'Page 2'],
      ['٣', 'Page 3'],
      // The name repeats the letter, so the letter is read as text.
      ['A', 'Option A'],
      ['X', 'X'],
      ['x', 'Remove x'],
      // No author-given name: nothing says the letter stands for something else.
      ['X', ''],
      ['X', '   '],
      // More than one character, or a symbol (symbols are `isSymbolOnlyText`'s job).
      ['OK', 'Close'],
      ['×', 'Close'],
      ['', 'Close'],
    ])('is false for %j named %j', (text, name) => expect(isIconLetter(text, name)).toBe(false));

    it('handles a long adversarial name', () => {
      expect(isIconLetter('X', `${'a '.repeat(100_000)}x`)).toBe(true);
      expect(isIconLetter('X', `x${' -'.repeat(100_000)}`)).toBe(false);
      expect(isIconLetter('X'.repeat(100_000), 'Close')).toBe(false);
    });
  });

  describe('detectSymbolContrast', () => {
    it('reports a faint letter used as an icon, which is all its button shows, as likely', () => {
      expect(detectSymbolContrast(glyphs(2.1), { text: 'X', alone: true, iconLetter: true })).toBe(
        'likely',
      );
    });

    it('passes a letter used as an icon at 3:1 or more, below the 4.5:1 text bar', () => {
      // ACT afw4f7 Passed Example 7: "X" in #666 on #000 is 3.66:1, named "Close".
      expect(
        detectSymbolContrast(glyphs(3.66), { text: 'X', alone: true, iconLetter: true }),
      ).toBeUndefined();
      expect(symbolMeetsContrast(glyphs(3.66))).toBe(true);
    });

    it('does not report a plain letter that is not used as an icon', () => {
      expect(detectSymbolContrast(glyphs(2.1), { text: 'X', alone: true })).toBeUndefined();
    });

    it('reports a faint symbol that is the only content of its link as likely', () => {
      expect(detectSymbolContrast(glyphs(1.6), { text: '→', alone: true })).toBe('likely');
    });

    it('asks about a faint symbol next to other visible content', () => {
      expect(detectSymbolContrast(glyphs(1.6), { text: '✓', alone: false })).toBe('needs-review');
    });

    it('asks when only part of the symbol falls under 3:1 over a busy background', () => {
      expect(detectSymbolContrast(glyphs(4, 2.4), { text: '→', alone: true })).toBe('needs-review');
    });

    it('passes a symbol at 3:1 or more, below the 4.5:1 text bar (non-text content, 1.4.11)', () => {
      expect(detectSymbolContrast(glyphs(3.4), { text: '→', alone: true })).toBeUndefined();
      expect(symbolMeetsContrast(glyphs(3.4))).toBe(true);
    });

    it('does not report punctuation or separators, and records no pass for them', () => {
      expect(detectSymbolContrast(glyphs(1.4), { text: '|', alone: true })).toBeUndefined();
      expect(symbolMeetsContrast(glyphs(1.4))).toBe(false);
    });

    it('decides nothing from too few glyph pixels', () => {
      expect(detectSymbolContrast(glyphs(1.2, 1.2, 10), { text: '→', alone: true })).toBe(
        undefined,
      );
      expect(symbolMeetsContrast(glyphs(9, 9, 10))).toBe(false);
      expect(detectSymbolContrast(undefined, { text: '→', alone: true })).toBeUndefined();
    });
  });
});
