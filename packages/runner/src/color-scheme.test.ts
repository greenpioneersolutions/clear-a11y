import type { Engine } from '@clear-a11y/browser';
import { createFinding, DARK_SCHEME_STATE, resolveConfig, type PassRecord } from '@clear-a11y/core';
import {
  colorSchemeEngines,
  darkPassConfig,
  darkPassEnabled,
  dropSchemeDuplicates,
  keepDarkPass,
  keptIncompleteInColorScheme,
  keptInColorScheme,
} from './color-scheme.js';

const finding = (
  ruleId: string,
  wcag: string[],
  state = DARK_SCHEME_STATE,
  message = 'Text "Total" has a contrast of 2.1:1 (needs 4.5:1).',
  selector = '#total',
) =>
  createFinding({
    ruleId,
    wcag,
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'https://example.com/', state, viewport: 'desktop' },
    target: { selector },
    message,
  });

describe('dark colour-scheme pass (#504)', () => {
  it('is off by default and on when colorSchemes lists dark', () => {
    expect(darkPassEnabled(resolveConfig())).toBe(false);
    expect(darkPassEnabled(resolveConfig({ colorSchemes: ['light', 'dark'] }))).toBe(true);
  });

  it('runs only axe-core, engine-visual and engine-keyboard, in their order', () => {
    const engine = (name: string): Engine => ({ name, run: async () => [] });
    const picked = colorSchemeEngines(
      ['engine-static', 'engine-keyboard', 'engine-states', 'engine-visual', 'engine-at'].map(
        engine,
      ),
    );
    expect(picked.map((e) => e.name)).toEqual([
      'engine-static',
      'engine-keyboard',
      'engine-visual',
    ]);
  });

  it('keeps colour criteria only: contrast, use of colour, non-text contrast and focus visible', () => {
    expect(keptInColorScheme({ ruleId: 'static/color-contrast', wcag: ['1.4.3'] })).toBe(true);
    expect(keptInColorScheme({ ruleId: 'static/link-in-text-block', wcag: ['1.4.1'] })).toBe(true);
    expect(keptInColorScheme({ ruleId: 'visual/non-text-contrast', wcag: ['1.4.11'] })).toBe(true);
    expect(keptInColorScheme({ ruleId: 'keyboard/focus-not-visible', wcag: ['2.4.7'] })).toBe(true);
    expect(keptInColorScheme({ ruleId: 'visual/reflow-clipped', wcag: ['1.4.10'] })).toBe(false);
    expect(keptInColorScheme({ ruleId: 'keyboard/focus-order-backward', wcag: ['2.4.3'] })).toBe(
      false,
    );
    expect(keptInColorScheme({ ruleId: 'static/image-alt', wcag: ['1.1.1'] })).toBe(false);
    // Carries 2.4.7, but script removing focus doesn't depend on the scheme.
    expect(
      keptInColorScheme({ ruleId: 'keyboard/focus-removed', wcag: ['2.4.7', '2.1.1', '3.2.1'] }),
    ).toBe(false);
    expect(
      keptInColorScheme({ ruleId: 'keyboard/focus-not-visible-forced-colors', wcag: ['2.4.7'] }),
    ).toBe(false);
  });

  it('keeps gaps for the whole page view, for kept rules and for unknown rules', () => {
    expect(keptIncompleteInColorScheme({})).toBe(true);
    expect(keptIncompleteInColorScheme({ ruleId: 'keyboard/focus-not-visible' })).toBe(true);
    expect(keptIncompleteInColorScheme({ ruleId: 'keyboard/click-not-focusable' })).toBe(false);
    expect(keptIncompleteInColorScheme({ ruleId: 'some/new-rule' })).toBe(true);
  });

  it('filters the pass output to colour criteria', () => {
    const pass = (ruleId: string, wcag: string[]): PassRecord => ({
      ruleId,
      wcag,
      engine: 'engine-visual',
      page: { url: 'https://example.com/', state: DARK_SCHEME_STATE, viewport: 'desktop' },
      selector: '#a',
    });
    const kept = keepDarkPass({
      findings: [
        finding('static/color-contrast', ['1.4.3']),
        finding('static/image-alt', ['1.1.1']),
      ],
      passes: [
        pass('visual/contrast-over-background', ['1.4.3']),
        pass('visual/target-size', ['2.5.8']),
      ],
      incompletePages: [
        {
          url: 'https://example.com/',
          state: DARK_SCHEME_STATE,
          viewport: 'desktop',
          engine: 'engine-keyboard',
          reason: 'cap',
          ruleId: 'keyboard/click-not-focusable',
        },
      ],
    });
    expect(kept.findings.map((f) => f.ruleId)).toEqual(['static/color-contrast']);
    expect(kept.passes?.map((p) => p.ruleId)).toEqual(['visual/contrast-over-background']);
    expect(kept.incompletePages).toEqual([]);
  });

  it('switches off the checks the scheme cannot change, keeping the user options', () => {
    const config = resolveConfig({
      colorSchemes: ['light', 'dark'],
      visual: { maxContrastCandidates: 10 },
      keyboard: { maxStops: 40 },
    });
    const dark = darkPassConfig(config);
    expect(dark.visual).toMatchObject({
      maxContrastCandidates: 10,
      reflow: false,
      textResize: false,
      textSpacing: false,
      targetSize: false,
      hover: false,
      motion: false,
    });
    expect(dark.visual['contrast']).toBeUndefined();
    expect(dark.keyboard).toMatchObject({
      maxStops: 40,
      maxOverlayProbes: 0,
      maxPointerProbes: 0,
      maxHoverContentProbes: 0,
      focusVisibleForcedColorsMaxStops: 0,
    });
    // The light pass's config is not changed.
    expect(config.visual['reflow']).toBeUndefined();
  });

  it('drops a dark finding that repeats its light finding word for word, and keeps a different measurement', () => {
    const light = finding('static/color-contrast', ['1.4.3'], 'default');
    const same = finding('static/color-contrast', ['1.4.3']);
    const different = finding(
      'static/color-contrast',
      ['1.4.3'],
      DARK_SCHEME_STATE,
      'Text "Total" has a contrast of 1.6:1 (needs 4.5:1).',
    );
    const onlyDark = finding(
      'static/color-contrast',
      ['1.4.3'],
      DARK_SCHEME_STATE,
      'Text "Help" has a contrast of 1.9:1 (needs 4.5:1).',
      '#help',
    );
    expect(dropSchemeDuplicates([light, same])).toEqual([light]);
    expect(dropSchemeDuplicates([light, different, onlyDark])).toEqual([
      light,
      different,
      onlyDark,
    ]);
    expect(different.id).not.toBe(light.id);
  });
});
