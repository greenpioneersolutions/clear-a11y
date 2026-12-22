import { classifyCustomControls, type RawControl } from './custom-control.js';

const raw = (o: Partial<RawControl>): RawControl => ({
  selector: '#ctl',
  tag: 'div',
  role: 'button',
  href: false,
  linkTarget: '',
  tabbable: true,
  visible: true,
  disabled: false,
  inComposite: false,
  ownContract: false,
  pointer: true,
  onclick: false,
  excluded: false,
  nested: false,
  name: 'Notify me',
  ...o,
});

describe('classifyCustomControls', () => {
  it('keeps focusable non-native elements with a control role', () => {
    for (const role of ['button', 'link', 'checkbox', 'switch', 'tab', 'menuitem'])
      expect(classifyCustomControls([raw({ role })])).toEqual([
        { kind: 'custom-control', selector: '#ctl', role },
      ]);
  });

  it('keeps a link given role="button" (GDS space bar row) and marks it as a link', () => {
    expect(classifyCustomControls([raw({ tag: 'a', href: true })])).toEqual([
      { kind: 'custom-control', selector: '#ctl', role: 'button', link: true },
    ]);
  });

  it('keeps a focusable element with no role only when it looks clickable', () => {
    expect(classifyCustomControls([raw({ role: null })])).toEqual([
      { kind: 'custom-control', selector: '#ctl' },
    ]);
    expect(
      classifyCustomControls([raw({ role: null, pointer: false, onclick: true })]),
    ).toHaveLength(1);
    // A scrollable code block with tabindex="0" is not a control.
    expect(classifyCustomControls([raw({ tag: 'pre', role: null, pointer: false })])).toEqual([]);
  });

  it('puts elements with a role before elements without one', () => {
    const out = classifyCustomControls([
      raw({ selector: '#plain', role: null }),
      raw({ selector: '#btn' }),
    ]);
    expect(out.map((w) => w.selector)).toEqual(['#btn', '#plain']);
  });

  it('leaves out what other checks or contracts cover, and what is unsafe to press', () => {
    const skipped: Partial<RawControl>[] = [
      { tag: 'button' },
      { tag: 'input' },
      { tag: 'summary' },
      { tag: 'a', href: true, role: 'link' },
      { tag: 'a', href: true, linkTarget: '_blank' },
      { tabbable: false }, // keyboard/click-not-focusable
      { visible: false },
      { disabled: true },
      { inComposite: true }, // tabs, menu, listbox... contracts
      { ownContract: true }, // aria-expanded: disclosure contract
      { excluded: true },
      { nested: true }, // a card holding a link: the click may land on the link
      { role: 'presentation' },
      { role: 'slider' },
      { name: 'Delete my account' },
    ];
    for (const o of skipped)
      expect(classifyCustomControls([raw(o)]), JSON.stringify(o)).toEqual([]);
  });
});
