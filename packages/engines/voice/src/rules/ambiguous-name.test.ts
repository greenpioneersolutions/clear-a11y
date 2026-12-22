import type { VoiceControl } from '../lib/types.js';
import { ambiguousNameRule, findAmbiguousGroups, spokenRoleOf } from './ambiguous-name.js';

const c = (selector: string, name: string, role = 'button'): VoiceControl => ({
  selector,
  name,
  role,
  visibleLabel: name,
  labelSource: 'content',
  tag: role === 'link' ? 'a' : 'button',
});

describe('voice/ambiguous-name', () => {
  it('has rule metadata', () => {
    expect(ambiguousNameRule.id).toBe('voice/ambiguous-name');
    expect(ambiguousNameRule.tier).toBe('needs-review');
  });

  it('groups buttons with the same name, in document order', () => {
    const groups = findAmbiguousGroups([
      c('#1', 'Edit'),
      c('#2', 'Delete'),
      c('#3', 'edit!'),
      c('#4', 'Edit'),
    ]);
    expect(groups).toEqual([
      {
        name: 'Edit',
        controls: [c('#1', 'Edit'), c('#3', 'edit!'), c('#4', 'Edit')],
        first: c('#1', 'Edit'),
        sameRoleRepeats: true,
      },
    ]);
  });

  it('does not group links alone, radios, distinct names or one-letter names', () => {
    expect(
      findAmbiguousGroups([
        c('#a', 'Read more', 'link'),
        c('#b', 'Read more', 'link'),
        c('#c', 'Yes', 'radio'),
        c('#d', 'Yes', 'radio'),
        c('#e', 'Edit home address'),
        c('#f', 'Edit work address'),
        c('#g', '+'),
        c('#h', '+'),
      ]),
    ).toEqual([]);
  });

  it('groups a button with a link of the same name, roles differing, on the button', () => {
    const [g, ...rest] = findAmbiguousGroups([
      c('#checkout-link', 'Checkout', 'link'),
      c('#checkout', 'Checkout'),
    ]);
    expect(rest).toEqual([]);
    expect(g?.controls.map((x) => x.selector)).toEqual(['#checkout-link', '#checkout']);
    expect(g?.first.selector).toBe('#checkout');
    // "click Checkout button" tells them apart in software that takes the control type.
    expect(g?.sameRoleRepeats).toBe(false);
  });

  it('keeps the repeat when two buttons share the name, even with a link beside them', () => {
    const [g] = findAmbiguousGroups([
      c('#l', 'Edit', 'link'),
      c('#b1', 'Edit'),
      c('#b2', 'Edit', 'ToggleButton'),
    ]);
    expect(g?.controls).toHaveLength(3);
    expect(g?.first.selector).toBe('#b1');
    // A toggle button is a button to the user: "click Edit button" still reaches two.
    expect(g?.sameRoleRepeats).toBe(true);
  });

  it('does not group a button with a checkbox, a tab or a menu item of the same name', () => {
    expect(
      findAmbiguousGroups([
        c('#b', 'Archive'),
        c('#x', 'Archive', 'checkbox'),
        c('#t', 'Archive', 'tab'),
        c('#m', 'Archive', 'menuitem'),
      ]),
    ).toEqual([]);
  });

  it('says buttons, toggle and pop-up buttons by one control type, and links by another', () => {
    expect(spokenRoleOf('button')).toBe('button');
    expect(spokenRoleOf('ToggleButton')).toBe('button');
    expect(spokenRoleOf('PopUpButton')).toBe('button');
    expect(spokenRoleOf('link')).toBe('link');
    expect(spokenRoleOf('radio')).toBeUndefined();
  });
});
