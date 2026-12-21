import {
  detectReflowVerticalText,
  hasVerticalScroll,
  REFLOW_VERTICAL_BLOCK_QUESTION,
  reflowVerticalTextRule,
  type ReflowVerticalTextInput,
} from './reflow-vertical-text.js';

const input = (over: Partial<ReflowVerticalTextInput> = {}): ReflowVerticalTextInput => ({
  writingMode: 'vertical',
  viewportHeight: 256,
  scrollHeight: 520,
  culprits: [{ kind: 'content' }],
  ...over,
});

describe('visual/reflow-vertical-text', () => {
  it('has rule metadata', () => {
    expect(reflowVerticalTextRule.id).toBe('visual/reflow-vertical-text');
    expect(reflowVerticalTextRule.wcag).toEqual(['1.4.10']);
    expect(reflowVerticalTextRule.tier).toBe('violation');
  });

  it('detects a page of vertical text that scrolls down at 256px tall', () => {
    expect(detectReflowVerticalText(input())).toBe(true);
  });

  it('does not flag a page of vertical text that only scrolls sideways', () => {
    expect(detectReflowVerticalText(input({ scrollHeight: 256 }))).toBe(false);
    expect(detectReflowVerticalText(input({ scrollHeight: 257 }))).toBe(false);
  });

  it('leaves horizontal pages to visual/reflow-horizontal-scroll', () => {
    expect(detectReflowVerticalText(input({ writingMode: 'horizontal' }))).toBe(false);
  });

  it('does not fail exempt content or media that makes the page taller', () => {
    expect(detectReflowVerticalText(input({ culprits: [{ kind: 'exempt' }] }))).toBe(false);
    expect(detectReflowVerticalText(input({ culprits: [{ kind: 'media' }] }))).toBe(false);
  });

  it('measures vertical scrolling with a pixel of tolerance', () => {
    expect(hasVerticalScroll({ viewportHeight: 256, scrollHeight: 258 })).toBe(true);
    expect(hasVerticalScroll({ viewportHeight: 256, scrollHeight: 257 })).toBe(false);
  });

  it('puts the question last', () => {
    expect(REFLOW_VERTICAL_BLOCK_QUESTION.trim().endsWith('?')).toBe(true);
  });
});
