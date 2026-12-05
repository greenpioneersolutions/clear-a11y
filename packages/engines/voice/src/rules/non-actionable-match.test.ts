import type { ClickableInfo } from '../lib/types.js';
import { classifyClickable, nonActionableMatchRule } from './non-actionable-match.js';

const k = (o: Partial<ClickableInfo>): ClickableInfo => ({
  selector: '#x',
  axRole: 'generic',
  ignored: false,
  name: '',
  visibleText: '',
  ownListener: false,
  onclick: false,
  focusable: false,
  pointer: false,
  tag: 'div',
  ...o,
});

describe('voice/non-actionable-match and voice/hidden-from-numbers', () => {
  it('has rule metadata', () => {
    expect(nonActionableMatchRule.id).toBe('voice/non-actionable-match');
    expect(nonActionableMatchRule.wcag).toEqual(['4.1.2']);
  });

  it('flags a text control the tree exposes as text (delegated handler: Tab stop + pointer)', () => {
    expect(classifyClickable(k({ visibleText: 'Subscribe', focusable: true, pointer: true }))).toBe(
      'non-actionable-match',
    );
    expect(
      classifyClickable(k({ visibleText: 'Subscribe', ownListener: true, axRole: 'StaticText' })),
    ).toBe('non-actionable-match');
  });

  it('flags an icon control without text as hidden from numbers', () => {
    expect(classifyClickable(k({ focusable: true, pointer: true }))).toBe('hidden-from-numbers');
    expect(classifyClickable(k({ onclick: true, visibleText: '♥' }))).toBe('hidden-from-numbers');
    expect(classifyClickable(k({ ownListener: true, ignored: true, axRole: 'button' }))).toBe(
      'hidden-from-numbers',
    );
  });

  it('does not flag exposed controls or elements that do not act like controls', () => {
    expect(
      classifyClickable(k({ axRole: 'button', ownListener: true, visibleText: 'Go' })),
    ).toBeUndefined();
    expect(classifyClickable(k({ pointer: true, visibleText: 'Card' }))).toBeUndefined();
    expect(
      classifyClickable(k({ focusable: true, visibleText: 'Scrollable region' })),
    ).toBeUndefined();
  });
});
