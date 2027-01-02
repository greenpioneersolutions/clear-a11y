import { resolveConfig, type ClearA11yConfig, type OptInFamily } from '@clear-a11y/core';
import { nativeLabelJudge } from '@clear-a11y/ai';
import { WIDGET_KINDS } from '@clear-a11y/engine-widgets';

/** Engine toggles that are on unless the config switches them off (every engine but `pdf`). */
const DEFAULT_ON_ENGINES = Object.entries(resolveConfig({}).engines)
  .filter(([, on]) => on)
  .map(([key]) => key);

interface PersonaSection {
  planner?: unknown;
  tasks?: unknown;
}

/**
 * True when the config runs every persona task: at least one task, and none that needs the AI
 * planner without an AI provider (the engine skips those).
 */
function allPersonaTasksRun(config: Pick<ClearA11yConfig, 'personas' | 'ai'>): boolean {
  const section = config.personas as PersonaSection | undefined;
  const tasks = Array.isArray(section?.tasks) ? (section.tasks as { planner?: unknown }[]) : [];
  if (!tasks.length) return false;
  if (config.ai.provider !== 'none') return true;
  return tasks.every((t) => (t?.planner ?? section?.planner ?? 'deterministic') !== 'ai');
}

/**
 * Opt-in rule families a run with this config looks for, sent as `coverage.optIn` so a missing
 * finding of a family the run didn't have is never counted as fixed:
 * - `ai`: an AI provider is configured and every AI judge runs (an `ai.judges` subset leaves the
 *   other judges' findings unchecked).
 * - `pdf`: `engines.pdf` is on.
 * - `persona`: `personas.tasks` lists tasks and all of them can run.
 * - `ocr`: `engines.ocr` is on (an OCR engine that isn't installed reports every page view
 *   incomplete, which drops the family again).
 * - `flash`: `visual.flash` is on and engine-visual runs (a flash check that fails or runs out of
 *   time on a page reports the family incomplete, which drops it again).
 *
 * App scans run the native engine set, which has no PDF, persona, OCR or web visual engine: only
 * `ai` can apply
 * (the native AI judge, when a provider is set and `ai.judges` is empty or lists
 * `native-label-quality`).
 */
export function optInFromConfig(
  config: Pick<ClearA11yConfig, 'ai' | 'engines' | 'personas' | 'visual'>,
  kind: ScanTargetKind = 'url',
): OptInFamily[] {
  const out: OptInFamily[] = [];
  if (kind === 'app') {
    // The native AI engine has one judge, run when `ai.judges` is empty or lists it.
    const judges: readonly string[] = config.ai.judges;
    if (
      config.ai.provider !== 'none' &&
      (judges.length === 0 || judges.includes(nativeLabelJudge.id))
    )
      out.push('ai');
    return out;
  }
  if (config.ai.provider !== 'none' && config.ai.judges.length === 0) out.push('ai');
  if (config.engines.pdf) out.push('pdf');
  if (allPersonaTasksRun(config)) out.push('persona');
  if (config.engines.ocr) out.push('ocr');
  if (config.engines.visual && raw(config.visual)['flash'] === true) out.push('flash');
  return out;
}

/** `visual.*` checks that run unless set to `false`. */
const VISUAL_CHECKS = [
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
] as const;

/** Per-engine options where `0` switches a check off, by config section. */
const ZERO_DISABLES = {
  visual: [
    'maxContrastCandidates',
    'maxNonTextCandidates',
    'maxHoverTriggers',
    'maxHoverFocusContrast',
  ],
  at: ['probeButtons', 'probeForms', 'probeFields', 'transientMessages'],
  keyboard: [
    'focusVisibleMaxStops',
    'focusVisibleMaxWidgets',
    'focusVisibleForcedColorsMaxStops',
    'maxOverlayProbes',
    'maxPointerProbes',
    'maxHoverContentProbes',
    // The runner's keyboard parity check of pointer-opened states (state-parity.ts, #193).
    'maxStateParityChecks',
    // Its search for states several steps deep (#193): `0` checks one-step states only.
    'maxStateParityPaths',
    // The runner's Tab walk at 320 CSS px and 200% text (tab-walk-zoom.ts).
    'zoomWalkMaxStops',
  ],
  states: ['maxStates', 'maxForms', 'maxInputs'],
  widgets: ['maxDialogProbes'],
} as const;

/** The kind of target a run scanned: URL and repo scans run the browser engines, app scans the native one. */
export type ScanTargetKind = 'url' | 'repo' | 'app';

type NarrowingConfig = Pick<
  ClearA11yConfig,
  'engines' | 'at' | 'visual' | 'keyboard' | 'states' | 'widgets' | 'viewports' | 'native'
>;

/** A config section read as raw values: options are never parsed here, so nothing can throw. */
const raw = (section: unknown): Record<string, unknown> =>
  section && typeof section === 'object' ? (section as Record<string, unknown>) : {};

/** `true` when a list option is set and leaves out one of `all`. */
const missesAny = (value: unknown, all: readonly string[]): boolean =>
  Array.isArray(value) && all.some((item) => !value.includes(item));

/** An app scan is narrowed when a `native.*` option skips a check the native engine runs by default. */
function appNarrowed(native: NarrowingConfig['native']): boolean {
  const options = raw(native);
  return (
    (Array.isArray(options['fontScales']) && options['fontScales'].length === 0) ||
    options['orientation'] === false ||
    options['audit'] === false
  );
}

/**
 * True when the config switches off a check that runs by default, so the run is narrowed to
 * `engines`: a scanned page is not covered for the checks that were off.
 *
 * URL and repo scans: an engine in `engines` (all but `pdf` are on by default), the
 * accessibility-tree engine's virtual screen reader, `at.narrowReadingOrder: false`, a `visual.*` check set to `false`, a
 * per-engine option that turns a check off with `0` (`visual.maxContrastCandidates`,
 * `visual.maxNonTextCandidates`, `visual.maxHoverTriggers`, `visual.maxHoverFocusContrast`,
 * `at.probeButtons`, `at.probeForms`,
 * `at.probeFields`, `at.transientMessages`, `keyboard.focusVisibleMaxStops`,
 * `keyboard.focusVisibleMaxWidgets`, `keyboard.focusVisibleForcedColorsMaxStops`,
 * `keyboard.maxOverlayProbes`,
 * `keyboard.maxPointerProbes`, `keyboard.maxHoverContentProbes`, `keyboard.maxStateParityChecks`,
 * `keyboard.maxStateParityPaths`, `keyboard.zoomWalkMaxStops`,
 * `states.maxStates`,
 * `states.maxForms`, `states.maxInputs`, `widgets.maxDialogProbes`), `states.viewports` leaving out a scanned viewport, or
 * `widgets.contracts` leaving out a widget kind.
 *
 * App scans ignore `engines.*` and `at.*` (the native engine set doesn't use them) and are
 * narrowed when `native.fontScales` is empty or `native.orientation` or `native.audit` is `false`.
 *
 * Volume caps (`keyboard.maxStops`, `states.maxCandidates`, ...) are not narrowing: they bound
 * work per page the same way on every run. Raw values are read, so an invalid option never throws.
 */
export function enginesNarrowedByConfig(
  config: NarrowingConfig,
  kind: ScanTargetKind = 'url',
): boolean {
  if (kind === 'app') return appNarrowed(config.native);

  const toggles = config.engines as Record<string, boolean | undefined>;
  if (DEFAULT_ON_ENGINES.some((key) => toggles[key] === false)) return true;
  const at = raw(config.at);
  if (at['virtualScreenReader'] === false) return true;
  // The runner's reading-order pass at 320 CSS px (narrow-reading-order.ts).
  if (at['narrowReadingOrder'] === false) return true;

  const visual = raw(config.visual);
  if (VISUAL_CHECKS.some((check) => visual[check] === false)) return true;

  const sections: Record<keyof typeof ZERO_DISABLES, Record<string, unknown>> = {
    visual,
    at,
    keyboard: raw(config.keyboard),
    states: raw(config.states),
    widgets: raw(config.widgets),
  };
  for (const [section, keys] of Object.entries(ZERO_DISABLES) as [
    keyof typeof ZERO_DISABLES,
    readonly string[],
  ][]) {
    if (keys.some((key) => sections[section][key] === 0)) return true;
  }

  const viewportNames = (config.viewports ?? []).map((viewport) => viewport.name);
  if (missesAny(sections.states['viewports'], viewportNames)) return true;
  return missesAny(sections.widgets['contracts'], WIDGET_KINDS);
}
