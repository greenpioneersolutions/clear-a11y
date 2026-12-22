import {
  detectEscapeDoesNotClose,
  escapeDoesNotCloseRule,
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
});
