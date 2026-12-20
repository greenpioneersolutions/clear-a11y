import { cssHoverTargets, parseHoverSelector, splitSelectorList } from './hover-triggers.js';

describe('splitSelectorList', () => {
  it('splits at top-level commas only', () => {
    expect(splitSelectorList('nav li:hover > ul, .menu:is(:hover, :focus-within) .panel')).toEqual([
      'nav li:hover > ul',
      '.menu:is(:hover, :focus-within) .panel',
    ]);
  });

  it('keeps commas inside attribute values', () => {
    expect(splitSelectorList('[data-x="a,b"]:hover > ul')).toEqual(['[data-x="a,b"]:hover > ul']);
  });
});

describe('parseHoverSelector', () => {
  it('splits a fly-out rule into trigger and revealed part', () => {
    expect(parseHoverSelector('.site-nav > ul > li:hover > ul')).toEqual({
      trigger: '.site-nav > ul > li',
      revealed: '> ul',
    });
  });

  it('keeps descendant and sibling combinators in the revealed part', () => {
    expect(parseHoverSelector('.card:hover .actions')).toEqual({
      trigger: '.card',
      revealed: '.actions',
    });
    expect(parseHoverSelector('button.tip:focus + .bubble')).toEqual({
      trigger: 'button.tip',
      revealed: '+ .bubble',
    });
  });

  it('ignores rules that restyle the hovered element itself', () => {
    expect(parseHoverSelector('a:hover')).toBeUndefined();
    expect(parseHoverSelector('nav a:hover::after')).toBeUndefined();
  });

  it('drops every hover and focus pseudo-class from the trigger', () => {
    expect(parseHoverSelector('li:hover:focus-within > .sub')).toEqual({
      trigger: 'li',
      revealed: '> .sub',
    });
  });

  it('can be limited to hover rules', () => {
    expect(parseHoverSelector('li:focus-within > ul', ['hover'])).toBeUndefined();
    expect(parseHoverSelector('li:hover > ul', ['hover'])).toEqual({
      trigger: 'li',
      revealed: '> ul',
    });
  });

  it('does not take look-alike pseudo-classes', () => {
    expect(parseHoverSelector('li:hovered > ul')).toBeUndefined();
  });

  it('needs something left of the pseudo-class', () => {
    expect(parseHoverSelector(':hover > ul')).toBeUndefined();
  });
});

describe('cssHoverTargets', () => {
  it('collects targets from every selector of every rule, once each', () => {
    expect(
      cssHoverTargets([
        'nav li:hover > ul, nav li:focus-within > ul',
        'nav li:hover > ul',
        'a:hover',
      ]),
    ).toEqual([{ trigger: 'nav li', revealed: '> ul' }]);
  });

  it('keeps only the events asked for', () => {
    expect(cssHoverTargets(['.tip:focus .bubble', '.menu:hover .panel'], ['hover'])).toEqual([
      { trigger: '.menu', revealed: '.panel' },
    ]);
  });
});
