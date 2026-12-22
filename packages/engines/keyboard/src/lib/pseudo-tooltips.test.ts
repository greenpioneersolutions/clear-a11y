import {
  attrLookup,
  cssContentText,
  isPseudoHidden,
  parsePseudoHoverSelector,
  pseudoHoverTargets,
  splitCompounds,
  stripCompound,
  type PseudoStyle,
} from './pseudo-tooltips.js';

const none = () => undefined;

describe('generated-content tooltips (#193)', () => {
  describe('splitCompounds', () => {
    it('splits at top-level combinators only', () => {
      expect(splitCompounds('.card:hover > .tip + span ~ em::after')).toEqual([
        { combinator: '', text: '.card:hover' },
        { combinator: '>', text: '.tip' },
        { combinator: '+', text: 'span' },
        { combinator: '~', text: 'em::after' },
      ]);
      expect(splitCompounds('li:nth-child(2n + 1) [data-x="a b"]:hover::after')).toEqual([
        { combinator: '', text: 'li:nth-child(2n + 1)' },
        { combinator: ' ', text: '[data-x="a b"]:hover::after' },
      ]);
      expect(splitCompounds('.hover\\:tip:hover::after')).toEqual([
        { combinator: '', text: '.hover\\:tip:hover::after' },
      ]);
    });
  });

  describe('stripCompound', () => {
    it('removes :hover, focus pseudo-classes and a trailing pseudo-element', () => {
      expect(stripCompound('.tip:hover::after')).toEqual({
        rest: '.tip',
        hover: true,
        focus: false,
        nested: false,
        pseudo: 'after',
      });
      expect(stripCompound('a:focus-visible:before')).toMatchObject({
        rest: 'a',
        focus: true,
        pseudo: 'before',
      });
      expect(stripCompound('li:not(:hover):first-child')).toMatchObject({
        rest: 'li:not(:hover):first-child',
        hover: false,
        nested: true,
      });
      expect(stripCompound('.hover\\:x:hovered')).toMatchObject({ rest: '.hover\\:x:hovered' });
    });
  });

  describe('parsePseudoHoverSelector', () => {
    it('reads a tooltip on the hovered element itself', () => {
      expect(parsePseudoHoverSelector('[data-tip]:hover::after', 'attr(data-tip)')).toMatchObject({
        trigger: '[data-tip]',
        owner: '[data-tip]',
        relation: 'self',
        pseudo: 'after',
        content: 'attr(data-tip)',
      });
      expect(parsePseudoHoverSelector('.icon:HOVER:before')).toMatchObject({
        trigger: '.icon',
        relation: 'self',
        pseudo: 'before',
      });
    });

    it('reads tooltips on a descendant or a later sibling of the hovered element', () => {
      expect(parsePseudoHoverSelector('.card:hover .tip::after')).toMatchObject({
        trigger: '.card',
        owner: '.card .tip',
        relation: 'ancestor',
      });
      expect(parsePseudoHoverSelector('ul > li:hover > span::after')).toMatchObject({
        trigger: 'ul > li',
        owner: 'ul > li > span',
        relation: 'ancestor',
      });
      expect(parsePseudoHoverSelector('.icon:hover + .tip::before')).toMatchObject({
        trigger: '.icon',
        owner: '.icon + .tip',
        relation: 'sibling',
      });
    });

    it('leaves alone what is not a hover-only pseudo-element tooltip', () => {
      // No pseudo-element: the pointer probe's job.
      expect(parsePseudoHoverSelector('.wrap:hover .hint')).toBeUndefined();
      // No :hover.
      expect(parsePseudoHoverSelector('.tip::after')).toBeUndefined();
      // Focus handled in the same selector.
      expect(parsePseudoHoverSelector('.wrap:focus-within .tip:hover::after')).toBeUndefined();
      expect(parsePseudoHoverSelector('.tip:is(:hover, :focus)::after')).toBeUndefined();
      // Too broad, or CSS nesting.
      expect(parsePseudoHoverSelector(':hover::after')).toBeUndefined();
      expect(parsePseudoHoverSelector('.x:hover *::after')).toBeUndefined();
      expect(parsePseudoHoverSelector('&:hover::after')).toBeUndefined();
    });
  });

  describe('pseudoHoverTargets', () => {
    it('splits selector lists, dedupes, and keeps the text from the rule that sets it', () => {
      const targets = pseudoHoverTargets([
        { selectorText: '.tip:hover::after, .tip:focus::after', content: '' },
        { selectorText: '.tip:hover::after', content: 'attr(data-tip)' },
        { selectorText: 'a:hover', content: '' },
      ]);
      expect(targets).toHaveLength(1);
      expect(targets[0]).toMatchObject({ trigger: '.tip', content: 'attr(data-tip)' });
    });
  });

  describe('cssContentText', () => {
    const attrs = attrLookup([
      ['data-tip', 'Deletes the draft for good'],
      ['ARIA-LABEL', 'Delete'],
    ]);

    it('reads strings and attr() in order', () => {
      expect(cssContentText('attr(data-tip)', attrs)).toBe('Deletes the draft for good');
      expect(cssContentText('"Tip: " attr(data-tip) "."', attrs)).toBe(
        'Tip: Deletes the draft for good.',
      );
      expect(cssContentText('attr(aria-label)', attrs)).toBe('Delete');
      expect(cssContentText('attr(data-missing, "Fallback text")', attrs)).toBe('Fallback text');
      expect(cssContentText('attr(data-missing)', attrs)).toBe('');
    });

    it('decodes CSS escapes', () => {
      expect(cssContentText('"caf\\e9  ok"', none)).toBe('café ok');
      expect(cssContentText('"a\\"b"', none)).toBe('a"b');
      expect(cssContentText('"line\\a two"', none)).toBe('line two');
    });

    it('draws nothing for none, normal, counters, urls and quote keywords', () => {
      expect(cssContentText('none', none)).toBe('');
      expect(cssContentText('normal', none)).toBe('');
      expect(cssContentText('counter(item) url(x.png) open-quote', none)).toBe('');
      expect(cssContentText('""', none)).toBe('');
    });

    it('stops at the alternative text after /', () => {
      expect(cssContentText('"New" / "Recently added"', none)).toBe('New');
    });

    it('reads a long adversarial value in bounded time', () => {
      const start = Date.now();
      cssContentText(`${'attr('.repeat(5000)}${'"\\'.repeat(5000)}`, none);
      cssContentText('a'.repeat(100_000), none);
      expect(Date.now() - start).toBeLessThan(1000);
    });
  });

  describe('isPseudoHidden', () => {
    const shown: PseudoStyle = {
      content: 'attr(data-tip)',
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      transform: 'none',
    };

    it('is false for a drawn pseudo-element', () => {
      expect(isPseudoHidden(shown)).toBe(false);
      expect(isPseudoHidden({ ...shown, transform: 'matrix(1, 0, 0, 1, 0, 0)' })).toBe(false);
    });

    it('is true when it draws nothing a person can read', () => {
      expect(isPseudoHidden({ ...shown, content: 'none' })).toBe(true);
      expect(isPseudoHidden({ ...shown, content: 'normal' })).toBe(true);
      expect(isPseudoHidden({ ...shown, display: 'none' })).toBe(true);
      expect(isPseudoHidden({ ...shown, visibility: 'hidden' })).toBe(true);
      expect(isPseudoHidden({ ...shown, opacity: '0' })).toBe(true);
      expect(isPseudoHidden({ ...shown, transform: 'matrix(0, 0, 0, 0, 0, 0)' })).toBe(true);
    });
  });

  it('splits long selectors in bounded time', () => {
    const start = Date.now();
    parsePseudoHoverSelector(`${'a:hover '.repeat(5000)}::after`);
    parsePseudoHoverSelector(`${'('.repeat(5000)}:hover::after`);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
