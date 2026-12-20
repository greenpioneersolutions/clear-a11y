import { detectLabelNoText, labelNoTextRule } from './label-no-text.js';

const field = { kind: 'field' as const, inNamedGroup: false };

describe('at/label-no-text', () => {
  it('has rule metadata', () => {
    expect(labelNoTextRule.id).toBe('at/label-no-text');
    expect(labelNoTextRule.wcag).toEqual(['2.4.6']);
    expect(labelNoTextRule.tier).toBe('likely');
  });

  it('finds labels that are only symbols', () => {
    for (const label of ['*', ':', ' * ', '→', '🔍', '--'])
      expect(detectLabelNoText({ ...field, label })).toBe('no-words');
  });

  it('finds labels that are only a number', () => {
    for (const label of ['1', '#2', '(3)', '4.', '5:', '6 *'])
      expect(detectLabelNoText({ ...field, label })).toBe('number-only');
  });

  it('passes labels with words, and fields with no label at all', () => {
    for (const label of ['Email *', 'Guest 2 name', 'Line 1', 'E', ''])
      expect(detectLabelNoText({ ...field, label })).toBeUndefined();
  });

  it('passes numbers that a group question or table row explains', () => {
    expect(detectLabelNoText({ label: '3', kind: 'choice', inNamedGroup: true })).toBeUndefined();
    expect(detectLabelNoText({ label: '3', kind: 'choice', inNamedGroup: false })).toBeUndefined();
    expect(detectLabelNoText({ ...field, label: '2', inNamedGroup: true })).toBeUndefined();
    expect(detectLabelNoText({ ...field, label: '2', inTableRow: true })).toBeUndefined();
  });

  it('passes symbol options inside a named group (a star rating), but not on their own', () => {
    expect(detectLabelNoText({ label: '★★', kind: 'choice', inNamedGroup: true })).toBeUndefined();
    expect(detectLabelNoText({ label: '★★', kind: 'choice', inNamedGroup: false })).toBe(
      'no-words',
    );
  });

  it('is fast on long input', () => {
    const start = performance.now();
    expect(detectLabelNoText({ ...field, label: `${'1'.repeat(50_000)}x` })).toBeUndefined();
    expect(detectLabelNoText({ ...field, label: `#${' '.repeat(50_000)}1` })).toBe('number-only');
    expect(performance.now() - start).toBeLessThan(200);
  });
});
