import {
  classifyPersistent,
  detectHoverContentNotPersistent,
  hoverContentNotPersistentRule,
  PERSISTENT_LIVE_QUESTION,
} from './hover-content-not-persistent.js';

describe('visual/hover-content-not-persistent', () => {
  it('has rule metadata', () => {
    expect(hoverContentNotPersistentRule.id).toBe('visual/hover-content-not-persistent');
    expect(hoverContentNotPersistentRule.wcag).toEqual(['1.4.13']);
  });

  it('detects content that disappears on its own', () => {
    expect(detectHoverContentNotPersistent({ appeared: true, visibleAfterWait: false })).toBe(true);
  });

  it('does not flag content that stays', () => {
    expect(detectHoverContentNotPersistent({ appeared: true, visibleAfterWait: true })).toBe(false);
    expect(detectHoverContentNotPersistent({ appeared: false, visibleAfterWait: false })).toBe(
      false,
    );
  });

  describe('classifyPersistent', () => {
    const hid = { appeared: true, visibleAfterWait: false, stillOnTrigger: true };

    it('is likely for content that hid itself while pointer or focus stayed', () => {
      expect(classifyPersistent({ ...hid, live: false })).toBe('likely');
    });

    it('asks about a live message that may no longer be valid', () => {
      expect(classifyPersistent({ ...hid, live: true })).toBe('needs-review');
      expect(PERSISTENT_LIVE_QUESTION.endsWith('?')).toBe(true);
    });

    it('reports nothing when the content stayed or the pointer or focus moved', () => {
      expect(classifyPersistent({ ...hid, visibleAfterWait: true, live: false })).toBeUndefined();
      expect(classifyPersistent({ ...hid, stillOnTrigger: false, live: false })).toBeUndefined();
    });
  });
});
