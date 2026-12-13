import { detectFocusRemoved, focusRemovedRule, type FocusRemovedInput } from './focus-removed.js';

const dropped = (over: Partial<FocusRemovedInput> = {}): FocusRemovedInput => ({
  dropped: true,
  visible: true,
  tiny: false,
  role: 'link',
  tag: 'a',
  ...over,
});

describe('keyboard/focus-removed', () => {
  it('has rule metadata', () => {
    expect(focusRemovedRule.id).toBe('keyboard/focus-removed');
    expect(focusRemovedRule.wcag).toEqual(['2.4.7', '2.1.1', '3.2.1']);
    expect(focusRemovedRule.tier).toBe('violation');
  });

  it('reports a link that loses focus as soon as Tab reaches it, with 2.1.1 (F55)', () => {
    expect(detectFocusRemoved(dropped())).toEqual({
      wcag: ['2.4.7', '2.1.1', '3.2.1'],
      control: true,
    });
  });

  it.each([
    ['button', 'button'],
    ['textbox', 'input'],
    ['combobox', 'select'],
    ['checkbox', 'input'],
    ['tab', 'div'],
    ['menuitem', 'li'],
    ['button', 'summary'],
  ])('treats role %s on <%s> as a control', (role, tag) => {
    expect(detectFocusRemoved(dropped({ role, tag }))?.control).toBe(true);
  });

  it('leaves out 2.1.1 for a focusable element with nothing to operate', () => {
    expect(detectFocusRemoved(dropped({ role: 'div', tag: 'div' }))).toEqual({
      wcag: ['2.4.7', '3.2.1'],
      control: false,
    });
    // <a tabindex="0"> without href: roleOf reports the tag, not "link".
    expect(detectFocusRemoved(dropped({ role: 'a', tag: 'a' }))?.control).toBe(false);
  });

  it('does not flag an element that kept focus', () => {
    expect(detectFocusRemoved(dropped({ dropped: false }))).toBeNull();
    expect(detectFocusRemoved(dropped({ dropped: undefined }))).toBeNull();
  });

  it('does not flag an element that hid itself or a visually hidden sentinel', () => {
    expect(detectFocusRemoved(dropped({ visible: false }))).toBeNull();
    expect(detectFocusRemoved(dropped({ tiny: true }))).toBeNull();
  });
});
