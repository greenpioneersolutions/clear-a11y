import { judgeFrameLanguages, type RawFrameLanguage } from './frame-language.js';
import { loadLanguageDetector } from './language-detector.js';

const ctx = {
  url: 'http://localhost/page.html',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};

const EN = 'Opening hours Open every weekday from nine in the morning until six in the evening.';
const ES =
  'Horario Abrimos de lunes a viernes, desde las nueve de la mañana hasta las seis de la tarde.';

const raw = (over: Partial<RawFrameLanguage> = {}): RawFrameLanguage => ({
  selector: '#hours-frame',
  html: '<iframe id="hours-frame" title="Library opening hours" srcdoc="…"></iframe>',
  url: 'about:srcdoc',
  rootTag: '<html>',
  htmlRoot: true,
  htmlLang: null,
  xmlLang: null,
  bodyLang: null,
  text: EN,
  visible: true,
  ...over,
});

describe('judgeFrameLanguages', () => {
  it('asks about a frame whose document has no lang, pointing at the <iframe>', async () => {
    const d = await loadLanguageDetector();
    const [f, ...rest] = judgeFrameLanguages(ctx, [raw()], d, 'en');
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      ruleId: 'at/frame-language-missing',
      tier: 'needs-review',
      wcag: ['3.1.1'],
      target: { selector: '#hours-frame' },
    });
    expect(f!.question).toContain('lang="en"');
    expect(f!.question).toMatch(/\?$/);
    expect(f!.message).toContain('(lang="en")');
    expect(f!.evidence.data).toMatchObject({
      frameUrl: 'about:srcdoc',
      frameRoot: '<html>',
      pageLang: 'en',
      detected: 'en',
    });
  });

  it("suggests the frame text's own language when it differs from the page's", async () => {
    const d = await loadLanguageDetector();
    const [f] = judgeFrameLanguages(ctx, [raw({ text: ES })], d, 'en');
    expect(f!.question).toContain('lang="es"');
    expect(f!.fix).toContain('lang="es"');
    expect(f!.message).toContain('Spanish (es)');
  });

  it('leaves frames with a lang, hidden frames and empty frames alone', async () => {
    const d = await loadLanguageDetector();
    const frames = [
      raw({ selector: '#a', htmlLang: 'en' }),
      raw({ selector: '#b', htmlLang: 'es', text: ES }),
      raw({ selector: '#c', visible: false }),
      raw({ selector: '#d', text: '' }),
    ];
    expect(judgeFrameLanguages(ctx, frames, d, 'en')).toEqual([]);
  });

  it('still asks, with no suggestion, when neither the text nor the page names a language', async () => {
    const d = await loadLanguageDetector();
    const [f] = judgeFrameLanguages(
      ctx,
      [raw({ text: 'Riverside Bakery Opening Hours' })],
      d,
      null,
    );
    expect(f!.question).not.toContain('lang="');
    expect(f!.question).toMatch(/\?$/);
    expect(f!.evidence.data).not.toHaveProperty('pageLang');
    expect(f!.evidence.data).not.toHaveProperty('detected');
  });
});
