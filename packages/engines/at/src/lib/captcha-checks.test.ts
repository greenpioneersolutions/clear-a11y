import { analyzeCaptchas, type RawCaptchaElement, type RawCaptchaPage } from './captcha-checks.js';

const ctx = {
  url: 'http://x.test/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
};

const el = (over: Partial<RawCaptchaElement>): RawCaptchaElement => ({
  selector: '#x',
  tag: 'img',
  type: '',
  id: '',
  className: '',
  name: '',
  src: '',
  alt: '',
  attributes: {},
  nearTextInput: false,
  fieldText: '',
  instructions: '',
  visible: true,
  inProviderWidget: false,
  container: '',
  form: -1,
  scope: { audio: false, controls: [] },
  html: '<img>',
  ...over,
});

const page = (over: Partial<RawCaptchaPage>): RawCaptchaPage => ({
  elements: [],
  forms: [],
  controls: [],
  ...over,
});

const rules = (raw: RawCaptchaPage) =>
  analyzeCaptchas(ctx as never, raw)
    .findings.map((f) => `${f.ruleId} ${f.target.selector} ${f.tier}`)
    .sort();

describe('analyzeCaptchas', () => {
  it('reports a purpose-less image CAPTCHA with no alternative, never as a violation', () => {
    const raw = page({
      elements: [
        el({
          selector: '#captcha-image',
          id: 'captcha-image',
          alt: 'Distorted characters',
          nearTextInput: true,
          fieldText: 'Characters in the image',
          form: 0,
          scope: { audio: false, controls: ['Send message'] },
        }),
      ],
      forms: [
        { selector: '#contact', currentPassword: false, otp: false, names: 'contact Send message' },
      ],
    });
    expect(rules(raw)).toEqual([
      'at/captcha-no-alternative #captcha-image likely',
      'at/captcha-purpose-missing #captcha-image likely',
    ]);
    const { inventory, findings } = analyzeCaptchas(ctx as never, raw);
    expect(inventory).toEqual([
      expect.objectContaining({
        selector: '#captcha-image',
        source: 'home-grown',
        challenge: 'text',
        form: '#contact',
        signIn: false,
        purposeText: 'Distorted characters',
        alternatives: ['none found'],
      }),
    ]);
    for (const f of findings) expect(f.tier).not.toBe('violation');
  });

  it('asks about an answer-like alt instead of reporting the purpose', () => {
    const raw = page({
      elements: [
        el({
          selector: '#captcha-image',
          id: 'captcha-image',
          alt: 'x7K9pQ',
          nearTextInput: true,
          scope: { audio: false, controls: ['Play audio challenge'] },
        }),
      ],
    });
    expect(rules(raw)).toEqual(['at/captcha-alt-answer #captcha-image needs-review']);
  });

  it('reports a text CAPTCHA in a sign-in form once, not its answer field again', () => {
    const forms = [{ selector: '#login', currentPassword: true, otp: false, names: 'Sign in' }];
    const elements = [
      el({
        selector: '#captcha-image',
        id: 'captcha-image',
        alt: 'Security check',
        nearTextInput: true,
        form: 0,
        scope: { audio: false, controls: ['Play audio challenge'] },
      }),
      el({ selector: '#captcha-answer', tag: 'input', type: 'text', name: 'captcha', form: 0 }),
    ];
    expect(rules(page({ elements, forms }))).toEqual(['at/captcha-sign-in #captcha-image likely']);
    const withPasskey = analyzeCaptchas(
      ctx as never,
      page({ elements, forms, controls: ['Sign in', 'Sign in with a passkey'] }),
    );
    const f = withPasskey.findings[0]!;
    expect(f.tier).toBe('needs-review');
    expect(f.question).toMatch(/passkey.*\?$/);
    expect(f.evidence.data?.['captcha']).toMatchObject({ signInMethods: ['passkey'] });
  });

  it('reports a sum question at sign-in', () => {
    const raw = page({
      elements: [
        el({ selector: '#sum', tag: 'input', type: 'text', fieldText: 'What is 3 + 4?', form: 0 }),
      ],
      forms: [{ selector: '#login', currentPassword: true, otp: false, names: 'Sign in' }],
    });
    expect(rules(raw)).toEqual(['at/captcha-sign-in #sum likely']);
  });

  it('does not report image selection at sign-in, and reads its parts as one check', () => {
    const raw = page({
      elements: [
        el({
          selector: '#captcha',
          tag: 'fieldset',
          id: 'captcha',
          alt: "Security check: prove you're human",
          instructions: 'Select all images with a bicycle.',
          form: 0,
          scope: { audio: false, controls: ['Play an audio challenge instead'] },
        }),
        el({
          selector: '#tile-a',
          tag: 'input',
          type: 'checkbox',
          name: 'captcha-tile',
          instructions: 'Select all images with a bicycle.',
          container: '#captcha',
          form: 0,
        }),
      ],
      forms: [{ selector: '#login', currentPassword: true, otp: false, names: 'Sign in' }],
    });
    expect(rules(raw)).toEqual([]);
    expect(analyzeCaptchas(ctx as never, raw).inventory).toHaveLength(1);
  });

  it('asks one question per provider and never reports the word captcha in a product image', () => {
    const raw = page({
      elements: [
        el({ selector: 'script', tag: 'script', src: 'https://www.google.com/recaptcha/api.js' }),
        el({
          selector: '#newsletter-captcha',
          tag: 'div',
          className: 'g-recaptcha',
          attributes: { 'data-sitekey': 'k' },
        }),
        el({ selector: 'textarea', tag: 'textarea', name: 'g-recaptcha-response' }),
        el({
          selector: '#product',
          src: '/shop/captcha-solver.png',
          alt: 'CaptchaSolver Pro box',
          nearTextInput: true,
          fieldText: 'Quantity',
        }),
      ],
    });
    expect(rules(raw)).toEqual(['at/captcha-provider #newsletter-captcha needs-review']);
    const f = analyzeCaptchas(ctx as never, raw).findings[0]!;
    expect(f.question).toContain('https://support.google.com/recaptcha/answer/6175971');
    expect(f.question).toMatch(/\?$/);
  });
});
