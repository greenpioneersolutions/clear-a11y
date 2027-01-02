import { resolveConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import { WIDGET_KINDS } from '@clear-a11y/engine-widgets';
import { enginesNarrowedByConfig, optInFromConfig } from './config-coverage.js';

const optIn = (input: ClearA11yConfigInput) => optInFromConfig(resolveConfig(input));
const narrowed = (input: ClearA11yConfigInput, kind?: 'url' | 'repo' | 'app') =>
  enginesNarrowedByConfig(resolveConfig(input), kind);

const task = (planner?: 'deterministic' | 'ai') => ({
  id: 'checkout',
  goal: 'Buy the shoe',
  match: '/shop',
  constraint: 'keyboard-only',
  success: { text: 'Thanks' },
  steps: [{ name: 'Buy' }],
  ...(planner ? { planner } : {}),
});

describe('optInFromConfig', () => {
  it('is empty for the default config', () => {
    expect(optIn({})).toEqual([]);
  });

  it('has ai with a provider on and every judge running', () => {
    expect(optIn({ ai: { provider: 'ollama' } })).toEqual(['ai']);
    expect(optIn({ ai: { provider: 'none' } })).toEqual([]);
    // A judge subset leaves the other judges' findings unchecked.
    expect(optIn({ ai: { provider: 'ollama', judges: ['alt-text'] } })).toEqual([]);
  });

  it('has pdf with engines.pdf on', () => {
    expect(optIn({ engines: { pdf: true } })).toEqual(['pdf']);
  });

  it('has ocr with engines.ocr on, and never for an app scan', () => {
    expect(optIn({ engines: { ocr: true } })).toEqual(['ocr']);
    expect(optIn({ engines: { pdf: true, ocr: true } })).toEqual(['pdf', 'ocr']);
    expect(optInFromConfig(resolveConfig({ engines: { ocr: true } }), 'app')).toEqual([]);
  });

  it('does not count engines.ocr off (its default) as narrowing the run', () => {
    expect(narrowed({ engines: { ocr: false } })).toBe(false);
  });

  it('has flash with visual.flash on and engine-visual running, and never for an app scan', () => {
    expect(optIn({ visual: { flash: true } })).toEqual(['flash']);
    expect(optIn({ engines: { ocr: true }, visual: { flash: true } })).toEqual(['ocr', 'flash']);
    expect(optIn({ visual: { flash: false } })).toEqual([]);
    // engine-visual off: the flash check never runs.
    expect(optIn({ engines: { visual: false }, visual: { flash: true } })).toEqual([]);
    expect(optInFromConfig(resolveConfig({ visual: { flash: true } }), 'app')).toEqual([]);
  });

  it('does not count visual.flash off (its default) or on as narrowing the run', () => {
    expect(narrowed({ visual: { flash: false } })).toBe(false);
    expect(narrowed({ visual: { flash: true } })).toBe(false);
  });

  it('has persona when personas lists tasks that can all run', () => {
    expect(optIn({ personas: { tasks: [task()] } })).toEqual(['persona']);
    expect(optIn({ personas: { tasks: [] } })).toEqual([]);
    // The AI planner is skipped without a provider, so not every task runs.
    expect(optIn({ personas: { tasks: [task(), task('ai')] } })).toEqual([]);
    expect(optIn({ personas: { planner: 'ai', tasks: [task()] } })).toEqual([]);
    expect(optIn({ personas: { planner: 'ai', tasks: [task('deterministic')] } })).toEqual([
      'persona',
    ]);
    expect(optIn({ ai: { provider: 'ollama' }, personas: { tasks: [task('ai')] } })).toEqual([
      'ai',
      'persona',
    ]);
  });

  it('lists every family that is on', () => {
    expect(
      optIn({
        ai: { provider: 'anthropic', apiKeyEnv: 'KEY' },
        engines: { pdf: true },
        personas: { tasks: [task()] },
      }),
    ).toEqual(['ai', 'pdf', 'persona']);
  });
});

describe('optInFromConfig by target kind', () => {
  const byKind = (input: ClearA11yConfigInput, kind: 'url' | 'repo' | 'app') =>
    optInFromConfig(resolveConfig(input), kind);
  const all = {
    ai: { provider: 'ollama' as const },
    engines: { pdf: true },
    personas: { tasks: [task()] },
  };

  it('gives an app scan only ai, even with pdf and personas configured', () => {
    expect(byKind(all, 'app')).toEqual(['ai']);
  });

  it('gives an app scan nothing without an AI provider', () => {
    expect(byKind({ ...all, ai: { provider: 'none' } }, 'app')).toEqual([]);
  });

  it('gives an app scan nothing when ai.judges leaves out the native judge', () => {
    expect(byKind({ ...all, ai: { provider: 'ollama', judges: ['alt-text'] } }, 'app')).toEqual([]);
  });

  it('gives an app scan ai when ai.judges lists the native judge', () => {
    expect(
      byKind({ ...all, ai: { provider: 'ollama', judges: ['native-label-quality'] } }, 'app'),
    ).toEqual(['ai']);
    // The web judges don't all run, so a URL scan still claims no ai.
    expect(
      byKind({ ...all, ai: { provider: 'ollama', judges: ['native-label-quality'] } }, 'url'),
    ).toEqual(['pdf', 'persona']);
  });

  it('leaves url and repo kinds unchanged', () => {
    expect(byKind(all, 'url')).toEqual(['ai', 'pdf', 'persona']);
    expect(byKind(all, 'repo')).toEqual(['ai', 'pdf', 'persona']);
  });
});

describe('enginesNarrowedByConfig', () => {
  it('is false for the default config and for opt-in engines turned on', () => {
    expect(narrowed({})).toBe(false);
    expect(narrowed({ engines: { pdf: true } })).toBe(false);
    expect(narrowed({ engines: { keyboard: true, pdf: false } })).toBe(false);
  });

  it('is true when an engine that runs by default is switched off', () => {
    for (const key of ['static', 'states', 'keyboard', 'visual', 'at', 'widgets', 'voice']) {
      expect(narrowed({ engines: { [key]: false } }), key).toBe(true);
    }
  });

  it("is true when the accessibility-tree engine's virtual screen reader is off", () => {
    expect(narrowed({ at: { virtualScreenReader: false } })).toBe(true);
    expect(narrowed({ at: { narrowReadingOrder: false } })).toBe(true);
    expect(narrowed({ at: { narrowReadingOrder: true } })).toBe(false);
    expect(narrowed({ at: { guidepup: true } })).toBe(false);
  });

  it('is true when a visual check is switched off', () => {
    for (const check of [
      'reflow',
      'textResize',
      'textSpacing',
      'contrast',
      'nonTextContrast',
      'linkColor',
      'targetSize',
      'hover',
      'motion',
      'orientation',
      'animatedImages',
    ]) {
      expect(narrowed({ visual: { [check]: false } }), check).toBe(true);
      expect(narrowed({ visual: { [check]: true } }), check).toBe(false);
    }
  });

  it('is true when a per-engine option switches a check off with 0', () => {
    const zeroes: [keyof ClearA11yConfigInput, string][] = [
      ['visual', 'maxContrastCandidates'],
      ['visual', 'maxNonTextCandidates'],
      ['visual', 'maxHoverTriggers'],
      ['visual', 'maxHoverFocusContrast'],
      ['at', 'probeButtons'],
      ['at', 'probeForms'],
      ['at', 'probeFields'],
      ['at', 'transientMessages'],
      ['keyboard', 'focusVisibleMaxStops'],
      ['keyboard', 'focusVisibleMaxWidgets'],
      ['keyboard', 'focusVisibleForcedColorsMaxStops'],
      ['keyboard', 'maxOverlayProbes'],
      ['keyboard', 'maxPointerProbes'],
      ['keyboard', 'maxHoverContentProbes'],
      ['keyboard', 'maxStateParityChecks'],
      ['keyboard', 'maxStateParityPaths'],
      ['keyboard', 'zoomWalkMaxStops'],
      ['states', 'maxStates'],
      ['states', 'maxForms'],
      ['states', 'maxInputs'],
      ['widgets', 'maxDialogProbes'],
    ];
    for (const [section, key] of zeroes) {
      expect(
        narrowed({ [section]: { [key]: 0 } } as ClearA11yConfigInput),
        `${section}.${key}`,
      ).toBe(true);
      // A lower cap still runs the check: volume caps are not narrowing.
      expect(
        narrowed({ [section]: { [key]: 1 } } as ClearA11yConfigInput),
        `${section}.${key}`,
      ).toBe(false);
    }
  });

  it('is false for volume caps, whatever their value', () => {
    expect(narrowed({ keyboard: { maxStops: 1 } })).toBe(false);
    expect(narrowed({ states: { maxCandidates: 1 } })).toBe(false);
    expect(narrowed({ voice: { maxControls: 1 } })).toBe(false);
    expect(narrowed({ widgets: { maxPerKind: 1 } })).toBe(false);
  });

  it('is true when states.viewports leaves out a scanned viewport', () => {
    const viewports = [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'mobile', width: 375, height: 667 },
    ];
    expect(narrowed({ viewports, states: { viewports: ['desktop', 'mobile'] } })).toBe(false);
    expect(narrowed({ viewports, states: { viewports: ['mobile', 'desktop', 'tablet'] } })).toBe(
      false,
    );
    expect(narrowed({ viewports, states: { viewports: ['desktop'] } })).toBe(true);
    expect(narrowed({ viewports, states: { viewports: [] } })).toBe(true);
    expect(narrowed({ viewports })).toBe(false);
  });

  it('is true when widgets.contracts leaves out a widget kind', () => {
    expect(narrowed({ widgets: { contracts: [...WIDGET_KINDS] } })).toBe(false);
    expect(narrowed({ widgets: { contracts: WIDGET_KINDS.slice(1) } })).toBe(true);
    expect(narrowed({ widgets: { contracts: [] } })).toBe(true);
  });

  it('reads raw values and never throws on an invalid option', () => {
    expect(narrowed({ visual: { contrast: 'no' } })).toBe(false);
    expect(narrowed({ states: { viewports: 'desktop' } })).toBe(false);
    expect(narrowed({ widgets: { contracts: 'tabs' } })).toBe(false);
  });

  it('treats repo scans like URL scans', () => {
    expect(narrowed({}, 'repo')).toBe(false);
    expect(narrowed({ engines: { visual: false } }, 'repo')).toBe(true);
    expect(narrowed({ visual: { contrast: false } }, 'repo')).toBe(true);
  });
});

describe('enginesNarrowedByConfig for app scans', () => {
  it('is false for the default config', () => {
    expect(narrowed({}, 'app')).toBe(false);
  });

  it('ignores engines.* and at.*, which the native engine set does not use', () => {
    expect(narrowed({ engines: { static: false } }, 'app')).toBe(false);
    expect(narrowed({ at: { virtualScreenReader: false } }, 'app')).toBe(false);
    expect(narrowed({ at: { probeButtons: 0 } }, 'app')).toBe(false);
  });

  it('is true when a native option skips a default check', () => {
    expect(narrowed({ native: { fontScales: [] } }, 'app')).toBe(true);
    expect(narrowed({ native: { fontScales: [1.5] } }, 'app')).toBe(false);
    expect(narrowed({ native: { orientation: false } }, 'app')).toBe(true);
    expect(narrowed({ native: { audit: false } }, 'app')).toBe(true);
  });

  it('does not count opt-in native checks left off', () => {
    expect(narrowed({ native: { keyboard: false, screenReader: false } }, 'app')).toBe(false);
  });
});
