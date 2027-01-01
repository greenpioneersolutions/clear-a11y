import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wordsOfPage } from './reader.js';
import {
  confidentWords,
  letterCount,
  MAX_OCR_TEXT,
  meanConfidence,
  missingFrom,
  normalizeWord,
  ocrText,
  wordsOf,
  type OcrWord,
} from './words.js';

/** Recorded tesseract.js output for the fixture PNGs (test/recorded/tesseract-pages.json). */
const recorded = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', 'test', 'recorded', 'tesseract-pages.json'),
    'utf-8',
  ),
) as { pages: Record<string, Parameters<typeof wordsOfPage>[0]> };
const page = (name: string) => wordsOfPage(recorded.pages[name] ?? {});

const w = (text: string, confidence = 95): OcrWord => ({ text, confidence });

describe('normalizeWord and wordsOf', () => {
  it('compares words in lower case, letters and digits only', () => {
    expect(normalizeWord('Coats,')).toBe('coats');
    expect(normalizeWord('“DAILY!”')).toBe('daily');
    expect(normalizeWord("Don't")).toBe('dont');
    expect(normalizeWord('café')).toBe('café');
    expect(wordsOf("Winter coats: half-price, don't miss it")).toEqual([
      'winter',
      'coats',
      'half',
      'price',
      'dont',
      'miss',
      'it',
    ]);
    expect(wordsOf('')).toEqual([]);
  });

  it('counts letters only', () => {
    expect(letterCount('20%')).toBe(0);
    expect(letterCount('on')).toBe(2);
    expect(letterCount('A1B2C3')).toBe(3);
  });

  it('stays linear on long adversarial input', () => {
    const long = `${'a'.repeat(50_000)}${' ,'.repeat(50_000)}`;
    expect(normalizeWord(long).length).toBeLessThanOrEqual(64);
    expect(wordsOf(long).length).toBeLessThanOrEqual(1);
  });
});

describe('confidentWords', () => {
  it('keeps words of three letters or more read at confidence 80 or more', () => {
    const words = [w('Free'), w('on'), w('20%'), w('every', 79.9), w('order', 80), w('Bak', NaN)];
    expect(confidentWords(words).map((x) => x.text)).toEqual(['Free', 'order']);
  });

  it('reads the recorded fixture banners word for word, and nothing in the photo', () => {
    expect(confidentWords(page('coats-offer-text.png')).map((x) => x.text)).toEqual([
      'Winter',
      'coats',
      'half',
      'price',
      'this',
      'week',
    ]);
    expect(confidentWords(page('free-delivery-text.png')).map((x) => x.text)).toEqual([
      'Free',
      'delivery',
      'every',
      'order',
    ]);
    expect(confidentWords(page('loaf-photo.png'))).toEqual([]);
  });
});

describe('missingFrom', () => {
  it('lists the words the text leaves out, allowing a plural s', () => {
    const words = [w('Winter'), w('coats'), w('half'), w('price')];
    expect(missingFrom(words, 'Offer').map((x) => x.text)).toEqual([
      'Winter',
      'coats',
      'half',
      'price',
    ]);
    expect(missingFrom(words, 'Winter coat, half price!')).toEqual([]);
    expect(missingFrom(words, 'WINTER COATS')).toEqual([w('half'), w('price')]);
  });
});

describe('ocrText and meanConfidence', () => {
  it('joins the words and caps the text at 500 characters', () => {
    expect(ocrText([w('Fresh'), w('bread'), w('daily')])).toBe('Fresh bread daily');
    const long = ocrText(Array.from({ length: 200 }, () => w('word')));
    expect(long.length).toBe(MAX_OCR_TEXT);
    expect(long.endsWith('…')).toBe(true);
  });

  it('averages confidence to a whole number', () => {
    expect(meanConfidence([w('a', 90), w('b', 95)])).toBe(93);
    expect(meanConfidence([])).toBe(0);
  });
});
