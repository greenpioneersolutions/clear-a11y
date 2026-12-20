import {
  detectHoverLinkUnreachable,
  hoverLinkMessage,
  hoverLinkUnreachableRule,
  keysToTry,
  type HoverLinkFacts,
} from './hover-link-unreachable.js';

const link = (id: string, facts: Partial<HoverLinkFacts> = {}): HoverLinkFacts => ({
  selector: `#${id}`,
  name: id,
  href: `https://example.test/${id}`,
  tabbableAtRest: false,
  reached: false,
  sameTargetElsewhere: false,
  ...facts,
});

describe('keyboard/hover-link-unreachable', () => {
  it('has rule metadata', () => {
    expect(hoverLinkUnreachableRule.id).toBe('keyboard/hover-link-unreachable');
    expect(hoverLinkUnreachableRule.wcag).toEqual(['2.1.1']);
    expect(hoverLinkUnreachableRule.tier).toBe('likely');
  });

  it('reports submenu links no key reached (the hover-only fly-out)', () => {
    const links = [link('web'), link('hosting')];
    expect(detectHoverLinkUnreachable(links)).toEqual(links);
  });

  it('does not flag links focus reached from the trigger (disclosure button, :focus-within)', () => {
    expect(detectHoverLinkUnreachable([link('web', { reached: true })])).toEqual([]);
  });

  it('does not flag links Tab stops on while the menu looks closed (opacity or clip)', () => {
    expect(detectHoverLinkUnreachable([link('web', { tabbableAtRest: true })])).toEqual([]);
  });

  it('does not flag links whose address another reachable link on the page also opens', () => {
    expect(detectHoverLinkUnreachable([link('web', { sameTargetElsewhere: true })])).toEqual([]);
  });

  it('reports only the links that stay out of reach', () => {
    expect(detectHoverLinkUnreachable([link('web', { reached: true }), link('hosting')])).toEqual([
      link('hosting'),
    ]);
  });
});

describe('keysToTry', () => {
  it('presses Enter only where it does not follow a link or submit a form', () => {
    expect(keysToTry({ navigates: false, submits: false })).toEqual([
      'Tab',
      'Enter',
      'Space',
      'ArrowDown',
      'ArrowRight',
    ]);
    expect(keysToTry({ navigates: true, submits: false })).toEqual([
      'Tab',
      'Space',
      'ArrowDown',
      'ArrowRight',
    ]);
    expect(keysToTry({ navigates: false, submits: true })).toEqual([
      'Tab',
      'ArrowDown',
      'ArrowRight',
    ]);
  });

  it('never presses Enter or Space on a control whose name says it changes something', () => {
    expect(keysToTry({ navigates: false, submits: false, unsafe: true })).toEqual([
      'Tab',
      'ArrowDown',
      'ArrowRight',
    ]);
  });
});

describe('hoverLinkMessage', () => {
  it('names the trigger, the links and the keys tried', () => {
    expect(
      hoverLinkMessage({
        trigger: '#nav-services',
        triggerName: 'Services',
        unreachable: [link('web'), link('hosting')],
        total: 2,
        keys: ['Tab', 'Space', 'ArrowDown', 'ArrowRight'],
        hasEntry: true,
      }),
    ).toBe(
      'Hovering "Services" shows 2 links ("web", "hosting") that keyboard users can\'t reach: Tab skips them, and Space, Down Arrow and Right Arrow on "Services" don\'t open them or move focus into them. Keyboard-only, switch and voice control users can\'t use these links.',
    );
  });

  it('says when only some links are out of reach, and when nothing can take focus', () => {
    const message = hoverLinkMessage({
      trigger: 'nav > ul > li',
      triggerName: '',
      unreachable: [link('hosting')],
      total: 3,
      keys: ['Tab'],
      hasEntry: false,
    });
    expect(message).toContain('shows 1 of its 3 links ("hosting")');
    expect(message).toContain('nothing in nav > ul > li can take keyboard focus');
  });
});
