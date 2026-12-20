import {
  classifyHoverOnlyContent,
  hoverOnlyContentRule,
  hoverOnlyMessage,
  normalizeText,
  sameShownText,
  type HoverOnlyFacts,
} from './hover-only-content.js';

const tooltip: HoverOnlyFacts = {
  text: 'Your driving licence number can be found in section 5 of your photocard',
  hasControls: false,
  stayedAfterLeave: false,
  keyboardTarget: 'label-control',
  shownOnFocus: false,
  textElsewhere: false,
};

describe('keyboard/hover-only-content', () => {
  it('has rule metadata', () => {
    expect(hoverOnlyContentRule.id).toBe('keyboard/hover-only-content');
    expect(hoverOnlyContentRule.wcag).toEqual(['2.1.1']);
    expect(hoverOnlyContentRule.tier).toBe('likely');
  });

  it('detects the barrier: a tooltip focus never shows (GDS pattern)', () => {
    expect(classifyHoverOnlyContent(tooltip)).toBe('likely');
    expect(classifyHoverOnlyContent({ ...tooltip, keyboardTarget: 'none' })).toBe('likely');
  });

  it('asks a person when the same words are on screen or announced', () => {
    expect(classifyHoverOnlyContent({ ...tooltip, textElsewhere: true })).toBe('needs-review');
  });

  it('does not flag the correct pattern: focus shows the same tooltip', () => {
    expect(classifyHoverOnlyContent({ ...tooltip, shownOnFocus: true })).toBeNull();
  });

  it('leaves menus of links, opened panels and empty content to other checks', () => {
    expect(classifyHoverOnlyContent({ ...tooltip, hasControls: true })).toBeNull();
    expect(classifyHoverOnlyContent({ ...tooltip, stayedAfterLeave: true })).toBeNull();
    expect(classifyHoverOnlyContent({ ...tooltip, text: ' ? ' })).toBeNull();
    expect(classifyHoverOnlyContent({ ...tooltip, text: '' })).toBeNull();
  });
});

describe('sameShownText', () => {
  it('matches the same words, whatever the spacing and case', () => {
    expect(sameShownText('Free  shipping\nover 50 EUR', ['free shipping over 50 EUR'])).toBe(true);
  });
  it('matches when one text holds the other (an arrow or a close label added)', () => {
    expect(sameShownText('Free shipping over 50 EUR', ['Close Free shipping over 50 EUR'])).toBe(
      true,
    );
  });
  it('does not match other text, or texts without words', () => {
    expect(sameShownText('Free shipping', ['Returns within 30 days'])).toBe(false);
    expect(sameShownText('?', ['?'])).toBe(false);
    expect(sameShownText('Free shipping', [])).toBe(false);
  });
  it('stays fast on a long adversarial text', () => {
    const long = `${'a '.repeat(50_000)}!`;
    const start = Date.now();
    sameShownText(long, [long]);
    normalizeText(`${' \t'.repeat(50_000)}x`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('hoverOnlyMessage', () => {
  it('quotes the text and says what the keyboard can do', () => {
    const m = hoverOnlyMessage({
      name: '?',
      text: 'Found in section 5',
      keyboardTarget: 'label-control',
      textElsewhere: false,
    });
    expect(m).toContain('"Found in section 5"');
    expect(m).toContain('Focusing the field it labels shows nothing');
    expect(m).toContain('never get this information');
  });
  it('shortens long text', () => {
    const m = hoverOnlyMessage({
      name: '',
      text: 'x'.repeat(300),
      keyboardTarget: 'none',
      textElsewhere: true,
    });
    expect(m).toContain('…');
    expect(m).toContain('This element');
    expect(m).toContain('may never see it');
  });
});
