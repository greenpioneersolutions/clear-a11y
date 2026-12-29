import {
  advisedKeyUnsafeOnFlowStep,
  detectKeyboardTrap,
  helpControlInCycle,
  keyboardTrapRule,
  parseAdvisedExitKeys,
  type KeyboardTrapInput,
} from './keyboard-trap.js';

const trapped: KeyboardTrapInput = {
  cycleSize: 1,
  tabbableCount: 3,
  escapedBackward: false,
  escapedAfterEscape: false,
  modalWithCloseControl: false,
};

describe('keyboard/keyboard-trap', () => {
  it('has rule metadata', () => {
    expect(keyboardTrapRule.id).toBe('keyboard/keyboard-trap');
    expect(keyboardTrapRule.wcag).toEqual(['2.1.2']);
  });

  it('detects the barrier: an editor that swallows Tab, Shift+Tab and Escape', () => {
    expect(detectKeyboardTrap(trapped)).toBe(true);
  });

  it('does not flag a component with a documented Escape-then-Tab exit', () => {
    expect(detectKeyboardTrap({ ...trapped, escapedAfterEscape: true })).toBe(false);
  });

  it('does not flag a component Shift+Tab can leave', () => {
    expect(detectKeyboardTrap({ ...trapped, escapedBackward: true })).toBe(false);
  });

  it('does not flag an open modal dialog with a close control', () => {
    expect(detectKeyboardTrap({ ...trapped, cycleSize: 2, modalWithCloseControl: true })).toBe(
      false,
    );
  });

  it('does not flag a cycle that covers every tabbable element', () => {
    expect(detectKeyboardTrap({ ...trapped, cycleSize: 3, tabbableCount: 3 })).toBe(false);
  });

  it('does not flag a trap whose advised exit works (ACT 80af7b passed examples 4 and 5)', () => {
    expect(detectKeyboardTrap({ ...trapped, escapedByAdvisedKey: true })).toBe(false);
    expect(detectKeyboardTrap({ ...trapped, escapedByAdvisedKey: false })).toBe(true);
  });
});

describe('parseAdvisedExitKeys', () => {
  it('reads key combinations a page tells users to press', () => {
    expect(parseAdvisedExitKeys('Press Ctrl+M to Exit')).toEqual(['Control+m']);
    expect(parseAdvisedExitKeys('press Alt + Shift + Q to leave the editor')).toEqual([
      'Alt+Shift+q',
    ]);
    expect(parseAdvisedExitKeys('Use Cmd-Esc or Control+F6')).toEqual([
      'Meta+Escape',
      'Control+F6',
    ]);
  });

  it('ignores text without a modifier combination (ACT 80af7b failed example 4)', () => {
    expect(parseAdvisedExitKeys('Go to the next element')).toEqual([]);
    expect(parseAdvisedExitKeys('Press Escape, then Tab')).toEqual([]);
    expect(parseAdvisedExitKeys('Shift-click to select several rows')).toEqual([]);
  });

  it('never sends browser shortcuts, and stops at three', () => {
    expect(parseAdvisedExitKeys('Press Ctrl+W to close')).toEqual([]);
    expect(parseAdvisedExitKeys('Ctrl+1 Ctrl+2 Ctrl+3 Ctrl+4 Ctrl+1')).toEqual([
      'Control+1',
      'Control+2',
      'Control+3',
    ]);
  });
});

describe('helpControlInCycle', () => {
  const stops = [
    { selector: '#a', role: 'button', name: 'Crop' },
    { selector: '#b', role: 'link', name: 'Keyboard help' },
    { selector: '#c', role: 'button', name: 'Rotate' },
  ];
  const members = new Set(['#a', '#b', '#c']);

  it('returns the selector of a help link in the loop', () => {
    expect(helpControlInCycle(stops, members)).toBe('#b');
  });

  it('returns undefined when no name looks like help', () => {
    expect(helpControlInCycle([stops[0]!, stops[2]!], members)).toBeUndefined();
  });

  it('ignores a help-like control outside the loop', () => {
    expect(helpControlInCycle(stops, new Set(['#a', '#c']))).toBeUndefined();
  });

  it('ignores elements that are not links or buttons', () => {
    const textbox = [{ selector: '#t', role: 'textbox', name: 'Help' }];
    expect(helpControlInCycle(textbox, new Set(['#t']))).toBeUndefined();
  });

  it('matches whole words only', () => {
    const tips = [{ selector: '#h', role: 'link', name: 'Helpful tips' }];
    expect(helpControlInCycle(tips, new Set(['#h']))).toBeUndefined();
    const help = [{ selector: '#h', role: 'link', name: 'Help' }];
    expect(helpControlInCycle(help, new Set(['#h']))).toBe('#h');
  });
});

describe('advisedKeyUnsafeOnFlowStep (flow pages, ADR 0035)', () => {
  it('never presses Enter or Space on a commit-like control or in a text field', () => {
    expect(
      advisedKeyUnsafeOnFlowStep('Control+Enter', { role: 'button', name: 'Place order' }),
    ).toBe(true);
    expect(advisedKeyUnsafeOnFlowStep('Shift+Space', { role: 'button', name: 'Pay now' })).toBe(
      true,
    );
    expect(advisedKeyUnsafeOnFlowStep('Alt+Enter', { role: 'textbox', name: 'Gift message' })).toBe(
      true,
    );
  });

  it('presses other keys, and Enter on controls that commit nothing', () => {
    expect(advisedKeyUnsafeOnFlowStep('Control+m', { role: 'button', name: 'Place order' })).toBe(
      false,
    );
    expect(advisedKeyUnsafeOnFlowStep('Control+Enter', { role: 'button', name: 'Help' })).toBe(
      false,
    );
    expect(advisedKeyUnsafeOnFlowStep('Alt+Shift+q', {})).toBe(false);
  });
});
