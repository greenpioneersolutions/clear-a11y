import { createFinding, type Finding } from '@clear-a11y/core';
import { loadLanguageDetector } from './language-detector.js';
import {
  judgeLanguageSwitch,
  labelNames,
  loadLanguageSwitchPicker,
  normalizeLabel,
  pickLanguageSwitcher,
  replacePageFinding,
  switchedBy,
  switcherTarget,
  type SwitcherCandidate,
} from './language-switcher.js';

const KNOWN = new Set(['en', 'fr', 'de', 'es', 'ru', 'ja', 'da', 'no', 'sv']);

const control = (name: string, o: { lang?: string; hreflang?: string } = {}) => ({
  name,
  lang: o.lang ?? '',
  hreflang: o.hreflang ?? '',
});

const EN =
  'Our bakery by the river is open every day except Monday. We start baking before dawn, and the first loaves come out of the oven at seven in the morning.';
const FR =
  'Notre boulangerie au bord de la rivière est ouverte tous les jours sauf le lundi. Nous commençons à cuire le pain avant l’aube, et les premières baguettes sortent du four à sept heures du matin.';
const DE =
  'Unsere Bäckerei am Fluss hat jeden Tag außer Montag geöffnet. Wir beginnen vor dem Morgengrauen zu backen, und die ersten Brote kommen um sieben Uhr morgens aus dem Ofen.';
const RU =
  'Наша пекарня у реки открыта каждый день, кроме понедельника. Мы начинаем печь хлеб до рассвета.';

describe('normalizeLabel', () => {
  it('drops accents, case, flags and punctuation', () => {
    expect(normalizeLabel('Français 🇫🇷')).toBe('francais');
    expect(normalizeLabel('  DEUTSCH ')).toBe('deutsch');
    expect(normalizeLabel('Français (FR)')).toBe('francais fr');
    expect(normalizeLabel('日本語')).toBe('日本語');
    expect(normalizeLabel('→ ')).toBe('');
  });

  it('stays fast and short on a long adversarial name', () => {
    const start = performance.now();
    const out = normalizeLabel(`${'a!'.repeat(50_000)}é`);
    expect(performance.now() - start).toBeLessThan(200);
    expect(out.length).toBeLessThanOrEqual(60);
  });
});

describe('labelNames', () => {
  it('accepts a language’s own name, its name in the page language, and the code beside it', () => {
    expect(labelNames('francais', 'fr', 'en', false)).toBe(true);
    expect(labelNames('french', 'fr', 'en', false)).toBe(true);
    expect(labelNames('fr francais', 'fr', 'en', false)).toBe(true);
    expect(labelNames('francais fr', 'fr', 'en', false)).toBe(true);
  });

  it('accepts the bare code only on a control tagged with that language', () => {
    expect(labelNames('fr', 'fr', 'en', true)).toBe(true);
    expect(labelNames('fr', 'fr', 'en', false)).toBe(false);
    expect(labelNames('', 'fr', 'en', true)).toBe(false);
  });
});

describe('switcherTarget', () => {
  it('finds the language a switcher names, by its own name or the page language’s name', () => {
    expect(switcherTarget(control('Français', { lang: 'fr' }), 'en', KNOWN)).toBe('fr');
    expect(switcherTarget(control('Deutsch'), 'en', KNOWN)).toBe('de');
    expect(switcherTarget(control('German'), 'en', KNOWN)).toBe('de');
    expect(switcherTarget(control('Español 🇪🇸'), 'en-GB', KNOWN)).toBe('es');
    expect(switcherTarget(control('日本語'), 'en', KNOWN)).toBe('ja');
    expect(switcherTarget(control('English'), 'fr', KNOWN)).toBe('en');
  });

  it('reads a code beside the name, and a bare code only with hreflang or lang', () => {
    expect(switcherTarget(control('FR Français'), 'en', KNOWN)).toBe('fr');
    expect(switcherTarget(control('Français (FR)'), 'en', KNOWN)).toBe('fr');
    expect(switcherTarget(control('FR', { hreflang: 'fr' }), 'en', KNOWN)).toBe('fr');
    expect(switcherTarget(control('FR'), 'en', KNOWN)).toBeNull();
    expect(switcherTarget(control('No'), 'en', KNOWN)).toBeNull();
  });

  it('falls back to the name when lang marks the label’s language, not the target', () => {
    expect(switcherTarget(control('French', { lang: 'en' }), 'en', KNOWN)).toBe('fr');
  });

  it('leaves out the page’s own language and close neighbours', () => {
    expect(switcherTarget(control('English', { lang: 'en' }), 'en', KNOWN)).toBeNull();
    expect(switcherTarget(control('English'), 'en-US', KNOWN)).toBeNull();
    expect(switcherTarget(control('Dansk', { lang: 'da' }), 'no', KNOWN)).toBeNull();
  });

  it('leaves out controls that are not language switchers', () => {
    expect(switcherTarget(control('Sign in'), 'en', KNOWN)).toBeNull();
    expect(switcherTarget(control('Read about our French bakery'), 'en', KNOWN)).toBeNull();
    expect(switcherTarget(control(''), 'en', KNOWN)).toBeNull();
    expect(switcherTarget(control(`Français ${'x'.repeat(40)}`), 'en', KNOWN)).toBeNull();
  });
});

describe('pickLanguageSwitcher', () => {
  const c = (selector: string, name: string, lang = ''): SwitcherCandidate => ({
    selector,
    html: `<button>${name}</button>`,
    name,
    lang,
    hreflang: '',
  });

  it('picks the first control that switches to another language', () => {
    expect(
      pickLanguageSwitcher(
        [
          c('#menu', 'Menu'),
          c('#en', 'English', 'en'),
          c('#fr', 'Français', 'fr'),
          c('#de', 'Deutsch'),
        ],
        'en',
        KNOWN,
      ),
    ).toMatchObject({ selector: '#fr', target: 'fr' });
  });

  it('returns null when there is none', () => {
    expect(pickLanguageSwitcher([c('#menu', 'Menu')], 'en', KNOWN)).toBeNull();
    expect(pickLanguageSwitcher([], 'en', KNOWN)).toBeNull();
  });
});

describe('judgeLanguageSwitch', () => {
  it('reports French text after a switch to French when lang still says English', async () => {
    const d = await loadLanguageDetector();
    const r = judgeLanguageSwitch({ target: 'fr', lang: 'en', texts: [FR] }, d);
    expect(r).toMatchObject({
      basis: 'detector',
      verdict: { declared: 'en', detected: 'fr', tier: 'likely' },
    });
  });

  it('accepts a switcher that updates lang (the correct pattern)', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguageSwitch({ target: 'fr', lang: 'fr', texts: [FR] }, d)).toBeNull();
    expect(judgeLanguageSwitch({ target: 'fr', lang: 'fr-CA', texts: [FR] }, d)).toBeNull();
  });

  it('says nothing when the text did not switch, or switched to another language', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguageSwitch({ target: 'fr', lang: 'en', texts: [EN] }, d)).toBeNull();
    expect(judgeLanguageSwitch({ target: 'fr', lang: 'en', texts: [DE] }, d)).toBeNull();
  });

  it('reports text in the target’s script on the script check', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguageSwitch({ target: 'ru', lang: 'en', texts: [RU] }, d)).toMatchObject({
      basis: 'script',
      verdict: { declared: 'en', foundScript: 'Cyrl' },
    });
  });

  it('skips a page with no lang', async () => {
    const d = await loadLanguageDetector();
    expect(judgeLanguageSwitch({ target: 'fr', lang: null, texts: [FR] }, d)).toBeNull();
  });
});

describe('loadLanguageSwitchPicker', () => {
  it('names the language of a switcher over the detector’s languages, for the state explorer', async () => {
    const pick = await loadLanguageSwitchPicker();
    expect(pick).not.toBeNull();
    expect(pick!(control('Français', { lang: 'fr' }), 'en')).toBe('fr');
    expect(pick!(control('Deutsch'), 'en')).toBe('de');
    expect(pick!(control('English', { lang: 'en' }), 'en')).toBeNull();
    expect(pick!(control('Opening hours'), 'en')).toBeNull();
  });
});

describe('switchedBy', () => {
  it('says how the language was switched: a button, a menu item or a select option', () => {
    expect(switchedBy('button', 'Français')).toEqual({
      message: 'pressing the language switcher "Français"',
      question: 'pressing "Français"',
    });
    expect(switchedBy('menu', 'Français').message).toBe('choosing "Français" in the language menu');
    expect(switchedBy('select', 'Français').question).toBe(
      'choosing "Français" in the language picker',
    );
  });
});

describe('replacePageFinding', () => {
  const finding = (ruleId: string, selector: string): Finding =>
    createFinding({
      ruleId,
      wcag: ['3.1.1'],
      tier: 'likely',
      confidence: 0.75,
      engine: 'engine-at',
      page: { url: 'http://localhost/', state: 'language#fr', viewport: 'desktop' },
      target: { selector },
      evidence: {},
      message: 'm',
    });

  it('keeps one finding saying lang is wrong: the one on the control that switched it', () => {
    const page = finding('at/page-language-mismatch', 'html');
    const part = finding('at/part-language-mismatch', '#quote');
    const onSwitch = finding('at/page-language-mismatch', '#lang-fr');
    expect(replacePageFinding([page, part], onSwitch)).toEqual([part, onSwitch]);
  });
});
