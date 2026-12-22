import type { FocusChange } from '../lib/pixels.js';
import {
  askAboutFrameFocus,
  classifyFocusIndicator,
  COMPOSITE_FOCUS_QUESTION,
  compositeFocusTier,
  focusNotVisibleRule,
  focusNotVisibleTier,
} from './focus-not-visible.js';

const change = (changed: number, strong: number, maxContrast = 1): FocusChange => ({
  total: 1000,
  changed,
  ratio: changed / 1000,
  bbox: null,
  strong,
  maxContrast,
});

describe('keyboard/focus-not-visible', () => {
  it('has rule metadata', () => {
    expect(focusNotVisibleRule.id).toBe('keyboard/focus-not-visible');
    expect(focusNotVisibleRule.wcag).toEqual(['2.4.7']);
  });

  it('detects the barrier: no pixel changes on focus', () => {
    expect(classifyFocusIndicator(change(0, 0), 24)).toBe('none');
  });

  it('asks for review when the change is faint (1px light-gray outline)', () => {
    expect(classifyFocusIndicator(change(140, 0, 1.4), 24)).toBe('weak');
  });

  it('asks for review when the change is tiny', () => {
    expect(classifyFocusIndicator(change(4, 4, 8), 24)).toBe('weak');
  });

  it('does not flag the correct pattern (3px outline with strong contrast)', () => {
    expect(classifyFocusIndicator(change(600, 560, 6.3), 24)).toBe('visible');
  });

  it('asks for review when the only change is content moving by a pixel (border swap)', () => {
    // Many strong pixels, but they are the label's text moved 1 px: no indicator was drawn.
    expect(classifyFocusIndicator(change(160, 120, 15), 24, true)).toBe('weak');
    // No change at all is still none, whatever the shift check said.
    expect(classifyFocusIndicator(change(0, 0), 24, true)).toBe('none');
  });

  it('reports no change as a violation, but asks when focus is inside an iframe', () => {
    expect(focusNotVisibleTier('none', false)).toBe('violation');
    expect(focusNotVisibleTier('none', true)).toBe('needs-review');
    expect(focusNotVisibleTier('weak', false)).toBe('needs-review');
    expect(focusNotVisibleTier('visible', true)).toBeNull();
  });

  it('reports focus on an element nobody can see as likely', () => {
    expect(focusNotVisibleTier('hidden', false)).toBe('likely');
  });

  describe('arrow-key focus inside a widget (#192)', () => {
    it('is likely when the item looks the same active and inactive', () => {
      expect(compositeFocusTier('none')).toBe('likely');
    });

    it('asks a person when the change is weak, and says nothing when it is visible', () => {
      expect(compositeFocusTier('weak')).toBe('needs-review');
      expect(compositeFocusTier('visible')).toBeNull();
      expect(COMPOSITE_FOCUS_QUESTION.endsWith('?')).toBe(true);
    });
  });
});

describe('askAboutFrameFocus (#196, GDS iframe pages)', () => {
  it('does not ask when the frame document has nothing in its own Tab order', () => {
    expect(askAboutFrameFocus({ count: 0 })).toBe(false);
  });

  it('asks when the frame holds controls', () => {
    expect(askAboutFrameFocus({ count: 2 })).toBe(true);
  });

  it('asks when the frame could not be read', () => {
    expect(askAboutFrameFocus(null)).toBe(true);
  });
});
