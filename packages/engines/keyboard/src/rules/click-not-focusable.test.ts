import {
  classifyClickCandidate,
  clickNotFocusableRule,
  compositeKeyboardPath,
  needsClickProbe,
  type ClickCandidate,
  type CompositeItem,
} from './click-not-focusable.js';

const div: ClickCandidate = {
  hasListener: false,
  hasOnclick: true,
  pointerCursor: true,
  focusableNearby: false,
  visible: true,
};

describe('keyboard/click-not-focusable', () => {
  it('has rule metadata', () => {
    expect(clickNotFocusableRule.id).toBe('keyboard/click-not-focusable');
    expect(clickNotFocusableRule.wcag).toEqual(['2.1.1']);
  });

  it('detects the barrier: a div with a click handler', () => {
    expect(classifyClickCandidate(div)).toBe('likely');
    expect(classifyClickCandidate({ ...div, hasOnclick: false, hasListener: true })).toBe('likely');
  });

  it('asks for review when only the cursor suggests a control', () => {
    expect(classifyClickCandidate({ ...div, hasOnclick: false })).toBe('needs-review');
  });

  it('reports a delegated handler only once a click proves it does something', () => {
    const card = { ...div, hasOnclick: false, pointerCursor: false, delegated: true };
    expect(classifyClickCandidate({ ...card, clickChanged: true })).toBe('likely');
    expect(classifyClickCandidate(card)).toBeNull();
    expect(classifyClickCandidate({ ...card, clickChanged: false })).toBeNull();
  });

  it('upgrades a pointer cursor whose click changed the page, and keeps the question otherwise', () => {
    const pointer = { ...div, hasOnclick: false };
    expect(classifyClickCandidate({ ...pointer, clickChanged: true })).toBe('likely');
    expect(classifyClickCandidate({ ...pointer, clickChanged: false })).toBe('needs-review');
  });

  it('sends delegated matches and pointer cursors to a real click, and nothing else', () => {
    const card = { ...div, hasOnclick: false, pointerCursor: false, delegated: true };
    // A delegated match classifies to null before its click, so it must still be probed.
    expect(needsClickProbe(card)).toBe(true);
    expect(needsClickProbe({ ...div, hasOnclick: false })).toBe(true);
    expect(needsClickProbe({ ...card, clickChanged: false })).toBe(false);
    expect(needsClickProbe(div)).toBe(false);
    expect(needsClickProbe({ ...card, focusableNearby: true })).toBe(false);
    expect(needsClickProbe({ ...card, visible: false })).toBe(false);
    expect(needsClickProbe({ ...div, hasOnclick: false, pointerCursor: false })).toBe(false);
  });

  it('does not flag the correct pattern (a button) or hidden elements', () => {
    expect(
      classifyClickCandidate({
        ...div,
        delegated: true,
        clickChanged: true,
        focusableNearby: true,
      }),
    ).toBeNull();
    expect(classifyClickCandidate({ ...div, focusableNearby: true })).toBeNull();
    expect(classifyClickCandidate({ ...div, visible: false })).toBeNull();
    expect(classifyClickCandidate({ ...div, hasOnclick: false, pointerCursor: false })).toBeNull();
  });
});

describe('keyboard/click-not-focusable on items of composite widgets', () => {
  // An option with its own click listener, like the combobox fixtures' countries.
  const option: ClickCandidate = { ...div, hasOnclick: false, hasListener: true };
  const combobox: CompositeItem = {
    itemRole: 'option',
    containerRole: 'listbox',
    via: 'combobox',
    owner: '#country-combobox',
    keyListener: true,
  };

  it('does not report an option a focusable combobox reaches with arrow keys', () => {
    expect(compositeKeyboardPath(combobox)).toBe(true);
    expect(classifyClickCandidate({ ...option, composite: combobox })).toBeNull();
  });

  it('does not report items reached by aria-activedescendant, the container or a roving tabindex', () => {
    for (const via of ['activedescendant', 'container', 'roving'] as const) {
      const item = { ...combobox, via, itemRole: 'menuitem', containerRole: 'menu' };
      expect(classifyClickCandidate({ ...option, composite: item })).toBeNull();
    }
  });

  it('still reports an option whose widget has no focusable owner', () => {
    const orphan: CompositeItem = { itemRole: 'option', containerRole: 'listbox', via: null };
    expect(compositeKeyboardPath(orphan)).toBe(false);
    expect(classifyClickCandidate({ ...option, composite: orphan })).toBe('likely');
  });

  it('still reports an option whose focusable owner listens to no keys', () => {
    const deaf = { ...combobox, keyListener: false };
    expect(classifyClickCandidate({ ...option, composite: deaf })).toBe('likely');
  });

  it('keeps the finding when the key listeners could not be read', () => {
    const unread: CompositeItem = {
      itemRole: 'option',
      containerRole: 'listbox',
      via: 'combobox',
      owner: '#country-combobox',
    };
    expect(compositeKeyboardPath(unread)).toBe(false);
    expect(classifyClickCandidate({ ...option, composite: unread })).toBe('likely');
  });

  it('does not send a reachable item to the click probe', () => {
    const pointerOnly = { ...div, hasOnclick: false, composite: combobox };
    expect(classifyClickCandidate(pointerOnly)).toBeNull();
    expect(needsClickProbe(pointerOnly)).toBe(false);
  });

  it('leaves elements outside composite widgets as they were', () => {
    expect(compositeKeyboardPath(undefined)).toBe(false);
    expect(classifyClickCandidate(option)).toBe('likely');
  });
});
