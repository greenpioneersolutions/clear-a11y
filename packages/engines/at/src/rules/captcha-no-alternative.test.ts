import {
  captchaAlternatives,
  captchaNoAlternativeRule,
  detectCaptchaNoAlternative,
} from './captcha-no-alternative.js';

describe('at/captcha-no-alternative', () => {
  it('has rule metadata', () => {
    expect(captchaNoAlternativeRule.id).toBe('at/captcha-no-alternative');
    expect(captchaNoAlternativeRule.wcag).toEqual(['1.1.1']);
    expect(captchaNoAlternativeRule.tier).toBe('likely');
  });

  it('flags a challenge with no audio version and no other route', () => {
    expect(
      detectCaptchaNoAlternative({
        audioElement: false,
        controls: ['Send message', 'Show another image'],
      }),
    ).toBe(true);
    expect(detectCaptchaNoAlternative({ audioElement: false, controls: [] })).toBe(true);
  });

  it('finds audio versions and other routes, and lists them for the evidence', () => {
    expect(captchaAlternatives({ audioElement: true, controls: [] })).toEqual(['audio element']);
    expect(
      captchaAlternatives({ audioElement: false, controls: ['Play audio challenge', 'Send'] }),
    ).toEqual(['audio control: "Play audio challenge"']);
    expect(
      captchaAlternatives({ audioElement: false, controls: ["Can't see the image? Contact us"] }),
    ).toEqual(['other route: "Can\'t see the image? Contact us"']);
    expect(detectCaptchaNoAlternative({ audioElement: false, controls: ['Listen'] })).toBe(false);
  });

  it('does not count words inside other words', () => {
    expect(
      detectCaptchaNoAlternative({ audioElement: false, controls: ['Display settings'] }),
    ).toBe(true);
  });
});
