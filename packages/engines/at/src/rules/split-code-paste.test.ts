import { detectSplitCodePaste, probeCode, splitCodePasteRule } from './split-code-paste.js';

describe('at/split-code-paste', () => {
  it('has rule metadata', () => {
    expect(splitCodePasteRule.id).toBe('at/split-code-paste');
    expect(splitCodePasteRule.wcag).toEqual(['3.3.8']);
    expect(splitCodePasteRule.tier).toBe('likely');
  });

  it('detects boxes that keep only the first character of a pasted code', () => {
    expect(detectSplitCodePaste({ oneTimeCode: false, boxes: 6, filled: 1 })).toBe(true);
    expect(detectSplitCodePaste({ oneTimeCode: false, boxes: 6, filled: 0 })).toBe(true);
  });

  it('does not flag boxes that take the code or carry the one-time-code token', () => {
    expect(detectSplitCodePaste({ oneTimeCode: false, boxes: 6, filled: 6 })).toBe(false);
    expect(detectSplitCodePaste({ oneTimeCode: true, boxes: 6, filled: 1 })).toBe(false);
  });

  it('reports nothing when the probe could not tell', () => {
    expect(detectSplitCodePaste({ oneTimeCode: false, boxes: 6, filled: undefined })).toBe(false);
  });

  it('pastes a code as long as the group, within bounds', () => {
    expect(probeCode(6)).toHaveLength(6);
    expect(probeCode(4)).toMatch(/^\d{4}$/);
    expect(probeCode(40)).toHaveLength(12);
    expect(probeCode(0)).toHaveLength(1);
  });
});
