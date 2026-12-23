import { axeRuleCatalog, AXE_VERSION } from './catalog.js';

describe('axeRuleCatalog', () => {
  it('lists the WCAG-tagged axe rules with their success criteria and help links', () => {
    const rules = axeRuleCatalog();
    expect(rules.length).toBeGreaterThan(40);
    const imageAlt = rules.find((r) => r.id === 'image-alt');
    expect(imageAlt?.wcag).toEqual(['1.1.1']);
    expect(imageAlt?.helpUrl).toMatch(
      /^https:\/\/dequeuniversity\.com\/rules\/axe\/[\d.]+\/image-alt$/,
    );
    expect(rules.every((r) => r.wcag.length > 0)).toBe(true);
    expect(rules.map((r) => r.id)).toEqual([...rules.map((r) => r.id)].sort());
    expect(AXE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('leaves out the axe rules the static layer turns off', () => {
    expect(axeRuleCatalog().map((r) => r.id)).not.toContain('frame-focusable-content');
  });
});
