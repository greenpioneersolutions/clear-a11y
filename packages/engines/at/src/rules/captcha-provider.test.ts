import {
  captchaProviderRule,
  providerQuestion,
  providerWcag,
  summarizeProviders,
  type ProviderSighting,
} from './captcha-provider.js';

const sighting = (over: Partial<ProviderSighting>): ProviderSighting => ({
  provider: 'recaptcha',
  mode: 'visible',
  signal: 'class',
  selector: '#captcha',
  widget: true,
  signIn: false,
  ...over,
});

describe('at/captcha-provider', () => {
  it('has rule metadata', () => {
    expect(captchaProviderRule.id).toBe('at/captcha-provider');
    expect(captchaProviderRule.wcag).toEqual(['1.1.1']);
    expect(captchaProviderRule.tier).toBe('needs-review');
  });

  it('asks once per provider, pointing at the widget rather than the script', () => {
    const summaries = summarizeProviders(
      [
        sighting({
          signal: 'script',
          selector: 'script:nth-of-type(2)',
          widget: false,
          mode: 'unknown',
        }),
        sighting({ selector: '#newsletter-captcha' }),
        sighting({ signal: 'field', selector: 'textarea', widget: false, mode: 'unknown' }),
      ],
      false,
    );
    expect(summaries).toEqual([
      {
        provider: 'recaptcha',
        mode: 'visible',
        selector: '#newsletter-captcha',
        signals: ['script', 'class', 'field'],
        signIn: false,
      },
    ]);
  });

  it('merges a bare data-sitekey widget into the provider its script names', () => {
    const summaries = summarizeProviders(
      [
        sighting({ provider: 'hcaptcha', signal: 'script', widget: false, mode: 'unknown' }),
        sighting({ provider: 'unknown', signal: 'sitekey', selector: '#box' }),
      ],
      false,
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ provider: 'hcaptcha', selector: '#box' });
  });

  it('counts an invisible check as part of signing in when the page has a sign-in form', () => {
    const [s] = summarizeProviders([sighting({ mode: 'invisible' })], true);
    expect(s!.signIn).toBe(true);
    expect(providerWcag(s!)).toEqual(['1.1.1', '3.3.8']);
    const q = providerQuestion(s!);
    expect(q).toContain('invisible (score-based)');
    expect(q).toContain('https://support.google.com/recaptcha/answer/6175971');
    expect(q).toMatch(/\?$/);
  });

  it("cites the provider's accessibility documentation in a question that ends with ?", () => {
    const [s] = summarizeProviders([sighting({ provider: 'turnstile' })], false);
    const q = providerQuestion(s!);
    expect(q).toContain('Cloudflare Turnstile');
    expect(q).toContain('https://developers.cloudflare.com/turnstile/');
    expect(q).toMatch(/\?$/);
    expect(providerWcag(s!)).toEqual(['1.1.1']);
    const [unknown] = summarizeProviders([sighting({ provider: 'unknown' })], false);
    expect(providerQuestion(unknown!)).toMatch(/a CAPTCHA service.*\?$/);
  });
});
