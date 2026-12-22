import {
  detectEscapeDoesNotClose,
  escapeDoesNotCloseRule,
  escapeFindingText,
  hasKeyboardCloseControl,
  isDialogKind,
  isOverlayKind,
  isOverlayLayer,
  type OverlayLayerFacts,
} from './escape-does-not-close.js';

const inFlow: OverlayLayerFacts = {
  dialog: false,
  modal: false,
  popupRole: false,
  popover: false,
  positioned: false,
  coversContent: false,
};

describe('keyboard/escape-does-not-close', () => {
  it('has rule metadata', () => {
    expect(escapeDoesNotCloseRule.id).toBe('keyboard/escape-does-not-close');
    expect(escapeDoesNotCloseRule.wcag).toEqual(['2.1.1']);
    expect(escapeDoesNotCloseRule.tier).toBe('needs-review');
  });

  it('detects the barrier: the overlay stays open after Escape', () => {
    expect(detectEscapeDoesNotClose({ openBefore: true, openAfter: true })).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(detectEscapeDoesNotClose({ openBefore: true, openAfter: false })).toBe(false);
    expect(detectEscapeDoesNotClose({ openBefore: false, openAfter: false })).toBe(false);
  });

  it('knows which state kinds are overlays and dialogs', () => {
    expect(isOverlayKind('modal')).toBe(true);
    expect(isOverlayKind('menu')).toBe(true);
    expect(isOverlayKind('accordion')).toBe(false);
    expect(isOverlayKind(undefined)).toBe(false);
    expect(isDialogKind('dialog')).toBe(true);
    expect(isDialogKind('menu')).toBe(false);
  });

  describe('only overlays are expected to close on Escape', () => {
    it('does not treat content shown in the page flow as an overlay (APG disclosure navigation)', () => {
      expect(isOverlayLayer(inFlow)).toBe(false);
    });

    it.each([
      ['a dialog', { dialog: true }],
      ['an aria-modal panel', { modal: true }],
      ['a role=menu or role=listbox popup', { popupRole: true }],
      ['an open popover or top-layer element', { popover: true }],
      ['an absolutely or fixed positioned panel', { positioned: true }],
      ['content painted over other page content', { coversContent: true }],
    ] as const)('treats %s as an overlay', (_label, facts) => {
      expect(isOverlayLayer({ ...inFlow, ...facts })).toBe(true);
    });
  });

  describe('a reachable Close button makes it a question (2026-12-21 decision)', () => {
    const working = {
      closeControl: '#close-settings',
      closeControlTabbable: true,
      closedByControl: true,
    };

    it('counts a visible close button that Tab reaches and that closes the overlay', () => {
      expect(hasKeyboardCloseControl(working)).toBe(true);
    });

    it.each([
      [
        'no close button',
        { closeControl: null, closeControlTabbable: false, closedByControl: false },
      ],
      ['a close button Tab cannot reach', { ...working, closeControlTabbable: false }],
      ['a close button that leaves it open', { ...working, closedByControl: false }],
    ] as const)('does not count %s', (_label, facts) => {
      expect(hasKeyboardCloseControl(facts)).toBe(false);
    });

    it('asks whether Escape should close it too, naming the close button', () => {
      const text = escapeFindingText('this modal', 'Keyboard-only and switch users', working);
      expect(text.message).toContain('`#close-settings`');
      expect(text.question).toContain('`#close-settings`');
      expect(text.question).toMatch(/Should Escape close it as well/);
      expect(text.question.endsWith('?')).toBe(true);
    });

    it('asks for another way out when Escape is the only one', () => {
      const none = { closeControl: null, closeControlTabbable: false, closedByControl: false };
      const text = escapeFindingText('this modal', 'Keyboard-only and switch users', none);
      expect(text.message).toContain('no close button');
      expect(text.question).toMatch(/another obvious keyboard way to close it/);
      expect(text.question.endsWith('?')).toBe(true);
    });

    it('says why a close button it found does not count', () => {
      const who = 'Keyboard-only and switch users';
      expect(
        escapeFindingText('this modal', who, { ...working, closeControlTabbable: false }).message,
      ).toContain("Tab can't reach");
      expect(
        escapeFindingText('this modal', who, { ...working, closedByControl: false }).message,
      ).toContain('left it open');
    });
  });
});
