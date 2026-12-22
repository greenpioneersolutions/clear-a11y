import { parseVisualConfig } from './config.js';

describe('parseVisualConfig', () => {
  it('fills defaults from an empty section', () => {
    const c = parseVisualConfig({});
    expect(c.reflow).toBe(true);
    expect(c.maxHoverTriggers).toBe(6);
    // #188: links and buttons measured in their hover and focus states.
    expect(c.maxHoverFocusContrast).toBe(10);
    // Moved forward on the page's controlled clock, not waited for (#211).
    expect(c.hoverPersistMs).toBe(10_000);
    expect(c.targetSizeEquivalent).toEqual([]);
    expect(c.targetSizeNarrow).toBe(false);
  });

  it('accepts overrides and rejects bad values', () => {
    expect(parseVisualConfig({ hover: false, hoverPersistMs: 2000 }).hoverPersistMs).toBe(2000);
    expect(() => parseVisualConfig({ maxHoverTriggers: -1 })).toThrow();
    expect(() => parseVisualConfig({ maxHoverFocusContrast: -1 })).toThrow();
    expect(parseVisualConfig({ maxHoverFocusContrast: 0 }).maxHoverFocusContrast).toBe(0);
  });
});
