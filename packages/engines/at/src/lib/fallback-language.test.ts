import { stubFallback } from '../../test/stub-detector.js';
import { loadFallbackDetector } from './fallback-detector.js';
import {
  assessFallback,
  closeForFallback,
  MAX_FALLBACK_DECLARED,
  MIN_FALLBACK_MARGIN,
  MIN_LETTERS_FALLBACK,
} from './fallback-language.js';

// The texts of the fallback fixture pages (fixtures/site/at/page-language-fallback*.html).
const SW =
  'Karibu kwenye maktaba yetu Maktaba yetu iko wazi kila siku isipokuwa Jumapili. Unaweza kuazima vitabu, kusoma magazeti na kutumia kompyuta bila malipo. Watoto wanakaribishwa kila Jumamosi asubuhi kwa hadithi na michezo. Tafadhali muulize mkutubi yeyote ikiwa unahitaji msaada wa kupata kitabu. Kadi ya maktaba ni bure kwa wakazi wote wa mji. Leta kitambulisho chako unapokuja kujiandikisha.';
const ID =
  'Selamat datang di perpustakaan kami Perpustakaan kami buka setiap hari kecuali hari Minggu. Anda dapat meminjam buku, membaca koran dan menggunakan komputer tanpa biaya. Anak-anak dipersilakan datang setiap Sabtu pagi untuk mendengarkan cerita dan bermain bersama. Silakan bertanya kepada petugas jika Anda memerlukan bantuan mencari buku. Kartu perpustakaan gratis untuk semua warga kota. Bawalah kartu identitas Anda saat mendaftar.';
const EN =
  'Welcome to our library Our library is open every day except Sunday. You can borrow books, read newspapers and use the computers free of charge. Children are welcome every Saturday morning for stories and games. Please ask any librarian if you need help finding a book. A library card is free for everyone who lives in the town. Bring your identity card when you come to sign up.';
// Welsh: a language franc-min doesn't know, so it scores nearly flat.
const CY =
  'Croeso i wefan y cyngor. Rydym yn darparu gwasanaethau i bobl sy’n byw ac yn gweithio yn yr ardal, gan gynnwys casglu sbwriel, ysgolion a llyfrgelloedd lleol.';

describe('assessFallback with franc-min', () => {
  it('reads an English lang on a Swahili page as Swahili, as needs-review', async () => {
    const a = assessFallback(SW, 'en', await loadFallbackDetector());
    expect(a).toMatchObject({
      kind: 'mismatch',
      verdict: { declared: 'en', detected: 'sw', tier: 'needs-review' },
    });
    if (a.kind !== 'mismatch') return;
    expect(a.verdict.declaredScore).toBeLessThanOrEqual(MAX_FALLBACK_DECLARED);
    expect(a.verdict.margin).toBeGreaterThanOrEqual(MIN_FALLBACK_MARGIN);
    expect(a.verdict.letters).toBeGreaterThanOrEqual(MIN_LETTERS_FALLBACK);
  });

  it('reads an Indonesian or Swahili lang on an English page as English', async () => {
    const f = await loadFallbackDetector();
    expect(assessFallback(EN, 'id', f)).toMatchObject({
      kind: 'mismatch',
      verdict: { declared: 'id', detected: 'en', tier: 'needs-review' },
    });
    expect(assessFallback(EN, 'sw-KE', f)).toMatchObject({
      kind: 'mismatch',
      verdict: { declared: 'sw', detected: 'en' },
    });
  });

  it('matches the correct patterns, Indonesian read as Malay included', async () => {
    const f = await loadFallbackDetector();
    expect(assessFallback(SW, 'sw', f)).toMatchObject({ kind: 'match', declared: 'sw' });
    expect(assessFallback(ID, 'id', f)).toMatchObject({ kind: 'match', declared: 'id' });
    expect(assessFallback(ID, 'ms', f)).toMatchObject({ kind: 'match' });
    expect(assessFallback(EN, 'en-GB', f)).toMatchObject({ kind: 'match', declared: 'en' });
    // A three-letter tag is compared in its two-letter form.
    expect(assessFallback(EN, 'eng', f)).toMatchObject({ kind: 'match', declared: 'en' });
  });

  it('leaves text in a language it does not know alone', async () => {
    const f = await loadFallbackDetector();
    // English lang on Welsh: the scores are nearly flat, so there's no clear winner.
    expect(assessFallback(CY, 'en', f)).toEqual({ kind: 'unchecked', reason: 'no-clear-winner' });
    // Welsh lang: franc-min doesn't score Welsh, so it can't say the page isn't Welsh.
    expect(assessFallback(EN, 'cy', f)).toEqual({ kind: 'unchecked', reason: 'unknown-language' });
  });

  it('waits for enough text', async () => {
    const f = await loadFallbackDetector();
    // franc reads this as Portuguese: too short to trust.
    expect(assessFallback('Fireworks over Paris', 'nl', f)).toEqual({
      kind: 'unchecked',
      reason: 'too-little-text',
    });
  });
});

describe('assessFallback', () => {
  const long = (word: string) => Array.from({ length: 20 }, () => word).join(' ');

  it('skips a page with no usable lang', () => {
    expect(assessFallback(long('maktaba'), null, stubFallback())).toEqual({
      kind: 'unchecked',
      reason: 'no-lang',
    });
    expect(assessFallback(long('maktaba'), 'und', stubFallback())).toMatchObject({
      reason: 'no-lang',
    });
  });

  it('counts letters after addresses and digits are removed', () => {
    const f = stubFallback();
    const text = `maktaba yetu ${'https://example.com/a-very-long-address-with-many-letters-in-it '.repeat(5)} 1234567890`;
    expect(assessFallback(text, 'en', f)).toEqual({ kind: 'unchecked', reason: 'too-little-text' });
    expect(f.seen).toEqual([]);
  });

  it('skips text that is mostly capitalised words', () => {
    expect(assessFallback(long('Maktaba'), 'en', stubFallback())).toEqual({
      kind: 'unchecked',
      reason: 'name',
    });
  });

  it('reports the best language, its lead and the declared score', () => {
    expect(assessFallback(long('maktaba'), 'en', stubFallback())).toEqual({
      kind: 'mismatch',
      verdict: {
        declared: 'en',
        detected: 'sw',
        letters: 140,
        declaredScore: 0.7,
        runnerUp: 'ha',
        margin: 0.15,
        tier: 'needs-review',
      },
    });
  });

  it('needs a clear winner over languages that are not its neighbours', () => {
    const flat = stubFallback([
      ['sw', 1],
      ['ha', 0.95],
      ['en', 0.6],
    ]);
    expect(assessFallback(long('maktaba'), 'en', flat)).toEqual({
      kind: 'unchecked',
      reason: 'no-clear-winner',
    });
    // Malay right behind Indonesian doesn't count against the lead.
    const neighbours = stubFallback([
      ['id', 1],
      ['ms', 0.99],
      ['en', 0.6],
    ]);
    expect(assessFallback(long('perpustakaan'), 'en', neighbours)).toMatchObject({
      kind: 'mismatch',
      verdict: { detected: 'id', runnerUp: 'en', margin: 0.4 },
    });
  });

  it('leaves a declared language that scores close to the best alone', () => {
    const close = stubFallback([
      ['sw', 1],
      ['en', 0.9],
    ]);
    expect(assessFallback(long('maktaba'), 'en', close)).toEqual({
      kind: 'unchecked',
      reason: 'borderline',
    });
  });

  it('needs the declared language scored, and something ranked at all', () => {
    expect(assessFallback(long('maktaba'), 'cy', stubFallback())).toEqual({
      kind: 'unchecked',
      reason: 'unknown-language',
    });
    expect(assessFallback(long('maktaba'), 'en', stubFallback([]))).toEqual({
      kind: 'unchecked',
      reason: 'unsure',
    });
  });

  it('treats close neighbours as a match', () => {
    const f = stubFallback([
      ['ms', 1],
      ['en', 0.6],
    ]);
    expect(assessFallback(long('perpustakaan'), 'id', f)).toMatchObject({ kind: 'match' });
    expect(closeForFallback('id', 'ms')).toBe(true);
    expect(closeForFallback('da', 'no')).toBe(true);
    expect(closeForFallback('en', 'sw')).toBe(false);
  });

  it('handles very long adversarial input', () => {
    const text = `${'a-'.repeat(50_000)}${'_'.repeat(50_000)}`;
    expect(assessFallback(text, `${'en-'.repeat(10_000)}x`, stubFallback())).toMatchObject({
      kind: expect.any(String),
    });
  });
});
