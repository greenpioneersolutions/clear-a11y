import {
  expectedScripts,
  judgeScript,
  scriptName,
  scriptTally,
  writtenIn,
} from './language-script.js';

const RU = 'Наша пекарня у реки открыта каждый день, кроме понедельника.';
const AR = 'مخبزنا على ضفة النهر مفتوح كل يوم ما عدا يوم الاثنين.';
const ZH = '我们位于河边的面包店除星期一外每天营业。';
const AM = 'በወንዙ ዳር ያለው ዳቦ ቤታችን ከሰኞ በስተቀር በየቀኑ ክፍት ነው።';
const TH = 'ยินดีต้อนรับ';
const EN = 'Our bakery by the river is open every day except Monday.';

describe('expectedScripts', () => {
  it('reads the usual script from the language tag', () => {
    expect(expectedScripts('en')).toEqual(['Latn']);
    expect(expectedScripts('en-GB')).toEqual(['Latn']);
    expect(expectedScripts('en_US')).toEqual(['Latn']);
    expect(expectedScripts('ru')).toEqual(['Cyrl']);
    expect(expectedScripts('ar')).toEqual(['Arab']);
    expect(expectedScripts('am')).toEqual(['Ethi']);
    expect(expectedScripts('th')).toEqual(['Thai']);
    expect(expectedScripts('el')).toEqual(['Grek']);
    expect(expectedScripts('iw')).toEqual(['Hebr']);
  });

  it('maps combined script tags to the scripts used together', () => {
    expect(expectedScripts('zh')).toEqual(['Hani']);
    expect(expectedScripts('zh-TW')).toEqual(['Hani']);
    expect(expectedScripts('ja')).toEqual(['Hani', 'Hira', 'Kana']);
    expect(expectedScripts('ko')).toEqual(['Hang', 'Hani']);
  });

  it('skips languages written in several scripts unless the tag names one', () => {
    for (const lang of ['sr', 'ku', 'az', 'pa', 'uz', 'mn', 'ms'])
      expect(expectedScripts(lang), lang).toBeNull();
    expect(expectedScripts('sr-Latn')).toEqual(['Latn']);
    expect(expectedScripts('sr-Cyrl')).toEqual(['Cyrl']);
    expect(expectedScripts('pa-Arab')).toEqual(['Arab']);
  });

  it('skips tags that name no language, private use and invalid tags', () => {
    for (const lang of ['', 'und', 'mul', 'zxx', 'qaa', 'x-klingon', 'english', '!!'])
      expect(expectedScripts(lang), lang).toBeNull();
    expect(expectedScripts(null)).toBeNull();
    expect(expectedScripts(undefined)).toBeNull();
  });

  it('answers whether a language is written in a script', () => {
    expect(writtenIn('ru', 'Cyrl')).toBe(true);
    expect(writtenIn('en', 'Cyrl')).toBe(false);
    expect(writtenIn('ja', 'Hani')).toBe(true);
    expect(writtenIn('sr', 'Latn')).toBe(false);
  });
});

describe('scriptTally', () => {
  it('counts letters per script, weighting Han characters', () => {
    const t = scriptTally('ab 中文');
    expect(t.letters).toBe(4);
    expect(t.byScript.get('Latn')).toBe(2);
    expect(t.byScript.get('Hani')).toBe(6);
    expect(t.weight).toBe(8);
  });
});

describe('judgeScript', () => {
  it.each([
    ['Cyrillic', RU, 'Cyrl'],
    ['Arabic', AR, 'Arab'],
    ['Han', ZH, 'Hani'],
    ['Ethiopic', AM, 'Ethi'],
  ])('reports English lang on %s text as likely', (_name, text, script) => {
    const v = judgeScript(text, 'en');
    expect(v).toMatchObject({
      declared: 'en',
      expectedScripts: ['Latn'],
      foundScript: script,
      tier: 'likely',
    });
    expect(v!.foundShare).toBe(1);
  });

  it('reports short text from 5 letters as needs-review', () => {
    expect(judgeScript(TH, 'en')).toMatchObject({
      foundScript: 'Thai',
      letters: 8,
      tier: 'needs-review',
    });
    expect(judgeScript('ไทย', 'en')).toBeNull();
  });

  it('accepts text in the script its language is written in', () => {
    expect(judgeScript(RU, 'ru')).toBeNull();
    expect(judgeScript(AR, 'ar')).toBeNull();
    expect(judgeScript(ZH, 'zh-Hans')).toBeNull();
    expect(judgeScript(AM, 'am')).toBeNull();
    expect(judgeScript(TH, 'th')).toBeNull();
    expect(judgeScript(EN, 'en')).toBeNull();
    // Japanese mixes Han and kana; Korean mixes Hangul and Han.
    expect(judgeScript('私たちのパン屋は月曜日以外毎日営業しています。', 'ja')).toBeNull();
    expect(judgeScript('우리 빵집은 월요일을 제외하고 매일 문을 엽니다.', 'ko')).toBeNull();
  });

  it('leaves languages of the same script to the detector', () => {
    expect(judgeScript(EN, 'de')).toBeNull();
    expect(judgeScript(RU, 'uk')).toBeNull();
  });

  it('skips languages written in several scripts', () => {
    expect(judgeScript('Dobrodošli u našu pekaru pored reke.', 'sr')).toBeNull();
    expect(judgeScript(RU, 'sr-Latn')).toMatchObject({ foundScript: 'Cyrl' });
  });

  it('skips mixed text: a Chinese page with an English menu', () => {
    expect(judgeScript(`Home About us Contact Shop ${ZH} ${ZH}`, 'zh')).toBeNull();
    expect(judgeScript(`${EN} ${ZH}`, 'en')).toBeNull();
  });

  it('skips short capitalised names in a cased script', () => {
    expect(judgeScript('Привет', 'en')).toBeNull();
    expect(judgeScript('Riverside Bakery', 'ru')).toBeNull();
  });

  it('keeps Latin text on a page in another script needs-review under 60 letters', () => {
    expect(judgeScript('Apple iPhone and iPad repairs while you wait', 'ru')).toMatchObject({
      foundScript: 'Latn',
      tier: 'needs-review',
    });
    expect(judgeScript(`${EN} ${EN}`, 'ru')).toMatchObject({ tier: 'likely' });
  });

  it('ignores digits, web addresses and e-mail addresses', () => {
    expect(judgeScript('https://example.ru/ 2024 info@example.ru', 'en')).toBeNull();
  });

  it('names scripts', () => {
    expect(scriptName('Cyrl')).toBe('Cyrillic');
    expect(scriptName('Ethi')).toBe('Ethiopic');
  });
});
