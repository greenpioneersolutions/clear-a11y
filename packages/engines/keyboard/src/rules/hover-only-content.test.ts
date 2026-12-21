import {
  classifyHoverOnlyContent,
  hasHoverText,
  hoverOnlyContentRule,
  hoverOnlyMessage,
  hoverShape,
  HoverShapeSampler,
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

  it('needs two letters or digits before text is worth reporting', () => {
    expect(hasHoverText('Opens in a new tab')).toBe(true);
    expect(hasHoverText(' → ')).toBe(false);
    expect(hasHoverText('i')).toBe(false);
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

describe('hoverShape', () => {
  const icon = {
    tag: 'button',
    classes: ['tip-icon'],
    attributes: ['class', 'type', 'aria-describedby', 'id'],
    role: '',
    parent: 'span.tip-wrap',
    source: 'describedby',
  };

  it('gives copies of one component the same shape, whatever their ids', () => {
    expect(hoverShape(icon)).toBe(
      hoverShape({ ...icon, attributes: ['id', 'aria-describedby', 'type', 'class'] }),
    );
    expect(hoverShape({ ...icon, classes: ['b', 'a'] })).toBe(
      hoverShape({ ...icon, classes: ['a', 'b'] }),
    );
  });

  it('tells a differently styled or differently found trigger apart', () => {
    const base = hoverShape(icon);
    expect(hoverShape({ ...icon, classes: ['legacy-help'] })).not.toBe(base);
    expect(hoverShape({ ...icon, parent: 'span.legacy-wrap' })).not.toBe(base);
    expect(hoverShape({ ...icon, source: 'css' })).not.toBe(base);
    expect(hoverShape({ ...icon, role: 'button' })).not.toBe(base);
    expect(hoverShape({ ...icon, attributes: ['class', 'data-bs-toggle'] })).not.toBe(base);
  });
});

describe('HoverShapeSampler', () => {
  it('probes two copies of a shape, then skips the rest when neither gave a finding', () => {
    const s = new HoverShapeSampler(8);
    for (let i = 0; i < 2; i++) {
      expect(s.decide('icon')).toBe('probe');
      s.record('icon', false);
    }
    for (let i = 0; i < 6; i++) expect(s.decide('icon')).toBe('same-shape');
    expect(s.decide('legacy')).toBe('probe');
    expect(s.count).toBe(3);
    expect(s.sameShape).toBe(6);
  });

  it('keeps probing a shape that gave a finding', () => {
    const s = new HoverShapeSampler(8);
    expect(s.decide('hint')).toBe('probe');
    s.record('hint', true);
    expect(s.decide('hint')).toBe('probe');
    s.record('hint', false);
    expect(s.decide('hint')).toBe('probe');
  });

  it('stops at the probe budget', () => {
    const s = new HoverShapeSampler(2);
    expect(s.decide('a')).toBe('probe');
    s.record('a', true);
    expect(s.decide('b')).toBe('probe');
    s.record('b', true);
    expect(s.decide('c')).toBe('budget');
    expect(s.count).toBe(2);
  });

  it('does not use the budget on skipped copies', () => {
    const s = new HoverShapeSampler(3);
    for (let i = 0; i < 2; i++) {
      s.decide('icon');
      s.record('icon', false);
    }
    for (let i = 0; i < 10; i++) s.decide('icon');
    expect(s.decide('legacy')).toBe('probe');
  });
});
