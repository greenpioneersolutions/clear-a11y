import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wordsOfPage } from '../lib/reader.js';
import {
  imageTextMessage,
  imageTextNotInAltRule,
  imageTextQuestion,
  judgeImageText,
  quoteText,
} from './image-text-not-in-alt.js';

const recorded = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', '..', 'test', 'recorded', 'tesseract-pages.json'),
    'utf-8',
  ),
) as { pages: Record<string, Parameters<typeof wordsOfPage>[0]> };
const page = (name: string) => wordsOfPage(recorded.pages[name] ?? {});
const w = (text: string, confidence = 95) => ({ text, confidence });

describe('ocr/image-text-not-in-alt', () => {
  it('has rule metadata: 1.1.1, likely, never a violation', () => {
    expect(imageTextNotInAltRule.id).toBe('ocr/image-text-not-in-alt');
    expect(imageTextNotInAltRule.wcag).toEqual(['1.1.1']);
    expect(imageTextNotInAltRule.tier).toBe('likely');
  });

  it('is likely when the alt misses most of the words (recorded banner, alt "Offer")', () => {
    const verdict = judgeImageText({
      alt: 'Offer',
      decorative: false,
      words: page('coats-offer-text.png'),
    });
    expect(verdict?.tier).toBe('likely');
    expect(verdict?.text).toBe('Winter coats half price this week');
    expect(verdict?.missing).toHaveLength(6);
    expect(verdict?.ocrConfidence).toBeGreaterThanOrEqual(90);
  });

  it('asks about an image marked as decoration that holds words (recorded strip, alt="")', () => {
    const verdict = judgeImageText({
      alt: '',
      decorative: true,
      words: page('free-delivery-text.png'),
    });
    expect(verdict?.tier).toBe('needs-review');
    expect(verdict?.text).toBe('Free delivery every order');
  });

  it('is quiet when the alt says the words (recorded shopfront sign)', () => {
    expect(
      judgeImageText({
        alt: 'Bakery shopfront with a sign saying Fresh bread daily',
        decorative: false,
        words: page('bakery-shopfront.png'),
      }),
    ).toBeNull();
  });

  it('is quiet on a photo with no words, and with fewer than three confident words', () => {
    expect(judgeImageText({ alt: '', decorative: true, words: page('loaf-photo.png') })).toBeNull();
    expect(
      judgeImageText({ alt: 'x', decorative: false, words: [w('Free'), w('delivery')] }),
    ).toBeNull();
    expect(
      judgeImageText({
        alt: 'x',
        decorative: false,
        words: [w('Free'), w('delivery'), w('today', 60)],
      }),
    ).toBeNull();
  });

  it('is quiet when half or more of the words are in the alt', () => {
    const words = [w('Winter'), w('coats'), w('half'), w('price')];
    expect(judgeImageText({ alt: 'Winter coats', decorative: false, words })).toBeNull();
    expect(judgeImageText({ alt: 'Winter sale', decorative: false, words })?.tier).toBe('likely');
  });

  it('leaves an image with no text alternative at all to the static layer', () => {
    expect(
      judgeImageText({ alt: null, decorative: false, words: page('coats-offer-text.png') }),
    ).toBeNull();
  });

  it('quotes the OCR text as data, and ends the question with a question mark', () => {
    const verdict = judgeImageText({
      alt: '',
      decorative: true,
      words: page('free-delivery-text.png'),
    });
    if (!verdict) throw new Error('expected a verdict');
    expect(imageTextMessage(verdict, '')).toContain('"Free delivery every order"');
    expect(imageTextQuestion(verdict).endsWith('?')).toBe(true);
    const likely = judgeImageText({
      alt: 'Offer',
      decorative: false,
      words: page('coats-offer-text.png'),
    });
    if (!likely) throw new Error('expected a verdict');
    expect(imageTextMessage(likely, 'Offer')).toContain('"Offer"');
    expect(quoteText('a'.repeat(300), 20)).toHaveLength(22);
  });
});
