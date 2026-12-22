import { detectSpacedWord, spacedLettersRule } from './spaced-letters.js';

describe('at/spaced-letters', () => {
  it('has rule metadata', () => {
    expect(spacedLettersRule.id).toBe('at/spaced-letters');
    expect(spacedLettersRule.wcag).toEqual(['1.3.2']);
    expect(spacedLettersRule.tier).toBe('likely');
  });

  it('finds a word spelled with spaces between its letters (F32)', () => {
    expect(detectSpacedWord('S A L E')).toEqual({ text: 'S A L E', word: 'SALE' });
    expect(detectSpacedWord('Big S A L E this weekend')?.word).toBe('SALE');
    expect(detectSpacedWord('W e l c o m e to the shop')?.word).toBe('Welcome');
    expect(detectSpacedWord('m e n u')?.word).toBe('menu');
    // No-break, thin and doubled spaces spread letters too.
    expect(detectSpacedWord('S\u00a0A\u00a0L\u00a0E')?.word).toBe('SALE');
    expect(detectSpacedWord('S\u2009A\u2009L\u2009E')?.word).toBe('SALE');
    expect(detectSpacedWord('S  A  L  E')?.word).toBe('SALE');
    expect(detectSpacedWord('"S A L E!"')?.word).toBe('SALE');
    expect(detectSpacedWord('Ν Ε Ο Σ')?.word).toBe('ΝΕΟΣ');
  });

  it('leaves initials, acronyms, lists of letters and codes alone', () => {
    expect(detectSpacedWord('J. R. R. Tolkien')).toBeNull();
    expect(detectSpacedWord('U.S.A. and U.K.')).toBeNull();
    expect(detectSpacedWord('N E W')).toBeNull();
    // An A to Z index, answer options, grades: letters in alphabetical order.
    expect(detectSpacedWord('A B C D E F G')).toBeNull();
    expect(detectSpacedWord('Choose a b c or d')).toBeNull();
    expect(detectSpacedWord('X X X X')).toBeNull();
    expect(detectSpacedWord('a B c D')).toBeNull();
    // Digits, CJK (no case) and words.
    expect(detectSpacedWord('1 2 3 4 5')).toBeNull();
    expect(detectSpacedWord('中 文 字 体')).toBeNull();
    expect(detectSpacedWord('I am a cat')).toBeNull();
    // Too far apart, or on separate lines: not one word.
    expect(detectSpacedWord('S     A     L     E')).toBeNull();
    expect(detectSpacedWord('S\nA\nL\nE')).toBeNull();
    expect(detectSpacedWord('S A\nL E')).toBeNull();
    expect(detectSpacedWord('')).toBeNull();
  });

  it('stays fast on long and adversarial text', () => {
    const started = performance.now();
    expect(detectSpacedWord('a. '.repeat(100_000))).toBeNull();
    expect(detectSpacedWord('S A L E '.repeat(100_000))).not.toBeNull();
    expect(detectSpacedWord(`${' '.repeat(100_000)}S A L E`)).toBeNull();
    expect(detectSpacedWord('\u00a0'.repeat(100_000))).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});
