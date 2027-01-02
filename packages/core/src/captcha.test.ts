import {
  CAPTCHA_HINT_SELECTOR,
  CAPTCHA_PROVIDER_IDS,
  CAPTCHA_PROVIDER_SELECTOR,
  CAPTCHA_PROVIDERS,
  captchaProvider,
  classifyCaptcha,
  isCaptchaImage,
  isCaptchaQuestion,
  isSumQuestion,
  providerOfUrl,
} from './captcha.js';

describe('CAPTCHA provider signatures', () => {
  it('has one signature per provider, each with an https source and accessibility doc', () => {
    expect(CAPTCHA_PROVIDERS.map((p) => p.id)).toEqual([...CAPTCHA_PROVIDER_IDS]);
    for (const p of CAPTCHA_PROVIDERS) {
      expect(p.source).toMatch(/^https:\/\//);
      expect(p.accessibilityDoc).toMatch(/^https:\/\//);
      expect(p.hosts.length).toBeGreaterThan(0);
    }
    expect(captchaProvider('hcaptcha').name).toBe('hCaptcha');
  });

  it('recognizes script and frame addresses of each provider', () => {
    expect(providerOfUrl('https://www.google.com/recaptcha/api.js')).toBe('recaptcha');
    expect(providerOfUrl('//www.gstatic.com/recaptcha/releases/x/recaptcha__en.js')).toBe(
      'recaptcha',
    );
    expect(providerOfUrl('https://js.hcaptcha.com/1/api.js')).toBe('hcaptcha');
    expect(providerOfUrl('https://challenges.cloudflare.com/turnstile/v0/api.js')).toBe(
      'turnstile',
    );
    expect(
      providerOfUrl('https://cdn.jsdelivr.net/npm/friendly-challenge@0.9.18/widget.module.min.js'),
    ).toBe('friendly-captcha');
    expect(providerOfUrl('https://abc123.edge.captcha-sdk.awswaf.com/abc/jsapi.js')).toBe(
      'aws-waf',
    );
    expect(providerOfUrl('https://static.geetest.com/v4/gt4.js')).toBe('geetest');
    expect(providerOfUrl('https://client-api.arkoselabs.com/v2/KEY/api.js')).toBe('arkose');
  });

  it('does not match look-alike hosts or other paths on shared hosts', () => {
    expect(providerOfUrl('https://www.google.com/maps/embed')).toBeUndefined();
    expect(providerOfUrl('https://cdn.jsdelivr.net/npm/lodash@4/lodash.min.js')).toBeUndefined();
    expect(providerOfUrl('https://nothcaptcha.com/api.js')).toBeUndefined();
    expect(providerOfUrl('https://hcaptcha.com.evil.example/api.js')).toBeUndefined();
    expect(providerOfUrl('/_assets/captcha/api.js')).toBeUndefined();
    expect(providerOfUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('builds selectors for the page from the signatures', () => {
    expect(CAPTCHA_PROVIDER_SELECTOR).toContain('.g-recaptcha');
    expect(CAPTCHA_PROVIDER_SELECTOR).toContain('[data-sitekey]');
    expect(CAPTCHA_PROVIDER_SELECTOR).toContain('iframe[src*="challenges.cloudflare.com"]');
    expect(CAPTCHA_HINT_SELECTOR).toContain(CAPTCHA_PROVIDER_SELECTOR);
    expect(CAPTCHA_HINT_SELECTOR).toContain('[id*="captcha" i]');
  });
});

describe('classifyCaptcha: providers', () => {
  it('classifies containers, scripts, frames and response fields', () => {
    expect(
      classifyCaptcha({
        tag: 'div',
        className: 'g-recaptcha',
        attributes: { 'data-sitekey': 'k' },
      }),
    ).toEqual({ source: 'provider', provider: 'recaptcha', mode: 'visible', signal: 'class' });
    expect(
      classifyCaptcha({ tag: 'iframe', src: 'https://newassets.hcaptcha.com/captcha/v1/x' }),
    ).toMatchObject({ provider: 'hcaptcha', signal: 'frame' });
    expect(classifyCaptcha({ tag: 'textarea', name: 'g-recaptcha-response' })).toMatchObject({
      provider: 'recaptcha',
      signal: 'field',
    });
    expect(
      classifyCaptcha({ tag: 'div', className: 'geetest_holder geetest_float' }),
    ).toMatchObject({ provider: 'geetest' });
    expect(classifyCaptcha({ tag: 'div', attributes: { 'data-sitekey': 'k' } })).toMatchObject({
      provider: 'unknown',
      signal: 'sitekey',
    });
  });

  it('reads invisible (score-based) modes from the markup', () => {
    const invisible = (s: Parameters<typeof classifyCaptcha>[0]) =>
      (classifyCaptcha(s) as { mode: string } | null)?.mode;
    expect(
      invisible({ tag: 'div', className: 'g-recaptcha', attributes: { 'data-size': 'invisible' } }),
    ).toBe('invisible');
    expect(invisible({ tag: 'button', className: 'h-captcha' })).toBe('invisible');
    expect(
      invisible({ tag: 'script', src: 'https://www.google.com/recaptcha/api.js?render=6Lc' }),
    ).toBe('invisible');
    expect(
      invisible({ tag: 'script', src: 'https://www.google.com/recaptcha/api.js?render=explicit' }),
    ).toBe('unknown');
    expect(invisible({ tag: 'div', className: 'grecaptcha-badge' })).toBe('invisible');
    expect(
      invisible({
        tag: 'div',
        className: 'cf-turnstile',
        attributes: { 'data-appearance': 'interaction-only' },
      }),
    ).toBe('invisible');
    expect(invisible({ tag: 'div', className: 'cf-turnstile' })).toBe('visible');
  });
});

describe('classifyCaptcha: home-grown', () => {
  it('classifies an image marked as a CAPTCHA next to a text field', () => {
    expect(
      classifyCaptcha({
        tag: 'img',
        id: 'captcha-image',
        alt: 'Distorted characters',
        nearTextInput: true,
      }),
    ).toEqual({ source: 'home-grown', challenge: 'text', signal: 'attribute' });
    expect(
      classifyCaptcha({ tag: 'canvas', className: 'securimage', nearTextInput: true }),
    ).toMatchObject({ challenge: 'text' });
  });

  it('needs a challenge field when only the address or alt says captcha', () => {
    expect(
      classifyCaptcha({
        tag: 'img',
        src: '/img/captcha.php',
        nearTextInput: true,
        fieldText: 'Enter the characters shown',
      }),
    ).toMatchObject({ challenge: 'text', signal: 'image' });
    // False friend: a product photo named captcha-solver.png beside a quantity field.
    expect(
      classifyCaptcha({
        tag: 'img',
        src: '/shop/captcha-solver.png',
        alt: 'CaptchaSolver Pro box',
        nearTextInput: true,
        fieldText: 'Quantity',
      }),
    ).toBeNull();
    expect(classifyCaptcha({ tag: 'img', src: '/shop/captcha-solver.png' })).toBeNull();
  });

  it('classifies an image-selection challenge by its instructions', () => {
    expect(
      classifyCaptcha({
        tag: 'div',
        id: 'captcha',
        instructions: 'Security check: select all images with a bicycle.',
      }),
    ).toMatchObject({ challenge: 'image-selection' });
    expect(
      classifyCaptcha({ tag: 'div', id: 'gallery', instructions: 'Select all images to download' }),
    ).toBeNull();
  });

  it('classifies sum questions and fields marked as a CAPTCHA', () => {
    expect(
      classifyCaptcha({ tag: 'input', type: 'text', fieldText: 'What is 3 + 4?' }),
    ).toMatchObject({ challenge: 'sum' });
    expect(classifyCaptcha({ tag: 'input', type: 'text', name: 'captcha_answer' })).toMatchObject({
      challenge: 'question',
    });
    expect(classifyCaptcha({ tag: 'input', type: 'email', fieldText: 'Email address' })).toBeNull();
  });

  it('ignores the word captcha in ordinary text and elements', () => {
    expect(
      classifyCaptcha({ tag: 'p', instructions: 'Why CAPTCHA is hard for blind people' }),
    ).toBeNull();
    expect(classifyCaptcha({ tag: 'a', src: 'https://example.com/captcha-history' })).toBeNull();
  });
});

describe('isSumQuestion and isCaptchaQuestion', () => {
  it('reads sums written with symbols and words', () => {
    expect(isSumQuestion('What is 3 + 4?')).toBe(true);
    expect(isSumQuestion('Solve: seven plus two')).toBe(true);
    expect(isSumQuestion('7 x 2 =')).toBe(true);
    expect(isSumQuestion("What's 10 − 3")).toBe(true);
  });

  it('needs a question cue and numbers on both sides', () => {
    expect(isSumQuestion('Age 18 - 65')).toBe(false);
    expect(isSumQuestion('Quantity')).toBe(false);
    expect(isSumQuestion('What is your name?')).toBe(false);
    expect(isSumQuestion('Flat 3 - 4')).toBe(false);
  });

  it('recognizes challenge labels', () => {
    expect(isCaptchaQuestion('Enter the characters shown')).toBe(true);
    expect(isCaptchaQuestion('CAPTCHA')).toBe(true);
    expect(isCaptchaQuestion('One-time code')).toBe(false);
  });

  it('stays fast on long adversarial input', () => {
    const long = `${'3 + '.repeat(20_000)}?`;
    expect(typeof isSumQuestion(long)).toBe('boolean');
    expect(isCaptchaQuestion('captcha '.repeat(50_000))).toBe(true);
    expect(providerOfUrl(`https://${'a.'.repeat(50_000)}com/`)).toBeUndefined();
  });
});

describe('isCaptchaImage', () => {
  it('counts images inside a provider widget and classified CAPTCHA images', () => {
    expect(isCaptchaImage({ tag: 'img', inProviderWidget: true })).toBe(true);
    expect(isCaptchaImage({ tag: 'img', id: 'captcha-img', nearTextInput: true })).toBe(true);
    expect(isCaptchaImage({ tag: 'img', alt: 'Team photo' })).toBe(false);
  });
});
