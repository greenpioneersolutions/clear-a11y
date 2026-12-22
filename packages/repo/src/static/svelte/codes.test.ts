import {
  cleanSvelteMessage,
  normalizeSvelteCode,
  SVELTE4_A11Y_CODES,
  SVELTE_A11Y_CODES,
  svelteRuleId,
  tagInMessage,
} from './codes.js';

describe('normalizeSvelteCode', () => {
  it('keeps Svelte 5 codes and rewrites Svelte 4 codes to them', () => {
    expect(normalizeSvelteCode('a11y_missing_attribute')).toBe('a11y_missing_attribute');
    expect(normalizeSvelteCode('a11y-missing-attribute')).toBe('a11y_missing_attribute');
    expect(normalizeSvelteCode('a11y-no-noninteractive-element-to-interactive-role')).toBe(
      'a11y_no_noninteractive_element_to_interactive_role',
    );
  });

  it("splits Svelte 4's a11y-structure into Svelte 5's two figcaption codes", () => {
    expect(
      normalizeSvelteCode(
        'a11y-structure',
        'A11y: <figcaption> must be first or last child of <figure>',
      ),
    ).toBe('a11y_figcaption_index');
    expect(
      normalizeSvelteCode(
        'a11y-structure',
        'A11y: <figcaption> must be an immediate child of <figure>',
      ),
    ).toBe('a11y_figcaption_parent');
  });

  it('drops warnings that are not about accessibility', () => {
    expect(normalizeSvelteCode('css_unused_selector')).toBeUndefined();
    expect(normalizeSvelteCode('missing-declaration')).toBeUndefined();
    expect(normalizeSvelteCode('legacy_mode_deprecated')).toBeUndefined();
  });

  it('turns every Svelte 4 code into a Svelte 5 code', () => {
    const v5 = new Set<string>(SVELTE_A11Y_CODES);
    for (const code of SVELTE4_A11Y_CODES) {
      const normalized = normalizeSvelteCode(code, 'first or last child');
      expect(v5.has(normalized ?? ''), `${code} -> ${normalized}`).toBe(true);
    }
  });

  it('names rule ids after the Svelte 5 code', () => {
    expect(svelteRuleId('a11y_autofocus')).toBe('svelte/a11y_autofocus');
  });
});

describe('cleanSvelteMessage', () => {
  it("drops Svelte 5's link line", () => {
    expect(
      cleanSvelteMessage(
        '`<img>` element should have an alt attribute\nhttps://svelte.dev/e/a11y_missing_attribute',
      ),
    ).toBe('`<img>` element should have an alt attribute');
  });

  it('drops Svelte 4\'s "A11y:" prefix and "See …" tail', () => {
    expect(cleanSvelteMessage('A11y: <img> element should have an alt attribute')).toBe(
      '<img> element should have an alt attribute',
    );
    expect(
      cleanSvelteMessage(
        'A11y: visible, non-interactive elements with an on:click event must be accompanied by a keyboard event handler. See https://svelte.dev/docs/accessibility-warnings#a11y-click-events-have-key-events for more details.',
      ),
    ).toBe(
      'visible, non-interactive elements with an on:click event must be accompanied by a keyboard event handler.',
    );
  });
});

describe('tagInMessage', () => {
  it('reads the first tag a message names, in either version', () => {
    expect(tagInMessage('`<img>` element should have an alt attribute')).toBe('img');
    expect(tagInMessage('<iframe> element should have a title attribute')).toBe('iframe');
    expect(
      tagInMessage(
        '`<input type="image">` element should have an alt, aria-label or aria-labelledby attribute',
      ),
    ).toBe('input');
    expect(tagInMessage('Avoid using autofocus')).toBeUndefined();
  });

  it('stays bounded on long input', () => {
    const long = `<${'a'.repeat(200_000)}`;
    const t0 = Date.now();
    expect(tagInMessage(long)).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
