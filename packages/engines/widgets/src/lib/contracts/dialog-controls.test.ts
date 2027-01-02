import { classifyLightboxes, LIGHTBOX_CONTRACT } from './dialog-controls.js';

describe('classifyLightboxes', () => {
  it('tests one shown trigger per gallery', () => {
    expect(
      classifyLightboxes([
        { trigger: '#a', visible: false, group: 'data:jacket' },
        { trigger: '#b', visible: true, group: 'data:jacket' },
        { trigger: '#c', visible: true, group: 'data:jacket' },
        { trigger: '#d', visible: true, group: 'ul.gallery' },
      ]),
    ).toEqual([
      { kind: 'lightbox', selector: '#b', trigger: '#b' },
      { kind: 'lightbox', selector: '#d', trigger: '#d' },
    ]);
  });
});

describe('LIGHTBOX_CONTRACT', () => {
  it('names the controls rule and walks with Tab and Shift+Tab', () => {
    expect(LIGHTBOX_CONTRACT.ruleIds).toContain('widgets/dialog-controls-keyboard');
    expect(LIGHTBOX_CONTRACT.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['Tab', 'Shift+Tab', 'Escape', 'ArrowRight']),
    );
  });
});
