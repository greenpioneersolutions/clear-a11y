import {
  detectIframeExcluded,
  iframeExcludedFromTabOrderRule,
  type IframeTabOrderInput,
} from './iframe-excluded-from-tab-order.js';

const base: IframeTabOrderInput = {
  tabIndex: -1,
  inert: false,
  visible: true,
  innerTabbable: 3,
  reachedByWalk: false,
};

describe('keyboard/iframe-excluded-from-tab-order', () => {
  it('has rule metadata', () => {
    expect(iframeExcludedFromTabOrderRule.id).toBe('keyboard/iframe-excluded-from-tab-order');
    expect(iframeExcludedFromTabOrderRule.wcag).toEqual(['2.1.1']);
    expect(iframeExcludedFromTabOrderRule.tier).toBe('violation');
  });

  it('reports a tabindex="-1" frame whose document has something Tab could reach (ACT akn7bn failed 1)', () => {
    expect(detectIframeExcluded(base)).toBe('violation');
    expect(detectIframeExcluded({ ...base, tabIndex: -5, innerTabbable: 1 })).toBe('violation');
  });

  it('accepts frames that stay in the Tab order (ACT akn7bn passed 1 and 2)', () => {
    expect(detectIframeExcluded({ ...base, tabIndex: 0 })).toBeNull();
    expect(detectIframeExcluded({ ...base, tabIndex: 2 })).toBeNull();
  });

  it('ignores frames with nothing to reach, hidden, 1x1 or inert frames (ACT akn7bn inapplicable)', () => {
    expect(detectIframeExcluded({ ...base, innerTabbable: 0 })).toBeNull();
    expect(detectIframeExcluded({ ...base, visible: false })).toBeNull();
    expect(detectIframeExcluded({ ...base, inert: true })).toBeNull();
  });

  it('trusts the walk when it did reach content inside the frame', () => {
    expect(detectIframeExcluded({ ...base, reachedByWalk: true })).toBeNull();
  });

  it('claims nothing about a frame whose document could not be read', () => {
    expect(detectIframeExcluded({ ...base, innerTabbable: null })).toBe('unknown');
    // ...but a frame that would be skipped anyway stays quiet.
    expect(detectIframeExcluded({ ...base, innerTabbable: null, visible: false })).toBeNull();
  });
});
