import { detectSvgNoName, svgNoNameRule, type SvgNoNameInput } from './svg-no-name.js';

const svg = (more: Partial<SvgNoNameInput>): SvgNoNameInput => ({
  hasRole: false,
  name: '',
  text: '',
  width: 200,
  height: 200,
  nearbyText: '',
  ...more,
});

describe('at/svg-no-name', () => {
  it('has rule metadata', () => {
    expect(svgNoNameRule.id).toBe('at/svg-no-name');
    expect(svgNoNameRule.wcag).toEqual(['1.1.1']);
    expect(svgNoNameRule.tier).toBe('needs-review');
  });

  it('detects a picture with no role, no name and no text (ACT e88epe)', () => {
    expect(detectSvgNoName(svg({ nearbyText: 'Best W3C logo:' }))).toBe(true);
    expect(detectSvgNoName(svg({ width: 24, height: 24 }))).toBe(true);
    // A large picture beside text is still asked about.
    expect(detectSvgNoName(svg({ width: 120, height: 60, nearbyText: 'Our partners' }))).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(detectSvgNoName(svg({ hasRole: true }))).toBe(false);
    expect(detectSvgNoName(svg({ name: 'W3C logo' }))).toBe(false);
    expect(detectSvgNoName(svg({ text: 'Sales by quarter' }))).toBe(false);
    // Glyph-sized, and icons beside their own word.
    expect(detectSvgNoName(svg({ width: 16, height: 16 }))).toBe(false);
    expect(detectSvgNoName(svg({ width: 200, height: 12 }))).toBe(false);
    expect(detectSvgNoName(svg({ width: 32, height: 32, nearbyText: 'Free returns' }))).toBe(false);
  });

  it('does not flag an svg whose named graphics expose its content (ACT 7d6734 passed 2)', () => {
    expect(detectSvgNoName(svg({ namedChildren: '1 circle' }))).toBe(false);
    expect(detectSvgNoName(svg({ namedChildren: 'Easy trail Moderate trail' }))).toBe(false);
  });

  it('still flags an svg whose graphics have a role but no name (ACT 7d6734 failed 3)', () => {
    expect(detectSvgNoName(svg({ namedChildren: '' }))).toBe(true);
    expect(detectSvgNoName(svg({ namedChildren: '  ' }))).toBe(true);
  });
});
