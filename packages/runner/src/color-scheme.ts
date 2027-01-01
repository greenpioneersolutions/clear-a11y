import type { Engine, Page } from '@clear-a11y/browser';
import {
  isColorSchemeState,
  type ClearA11yConfig,
  type ColorScheme,
  type Finding,
  type IncompletePage,
  type PassRecord,
  type RuleMeta,
} from '@clear-a11y/core';
import {
  ENGINE_NAME as KEYBOARD_ENGINE,
  rules as keyboardRules,
} from '@clear-a11y/engine-keyboard';
import { ENGINE_NAME as STATIC_ENGINE } from '@clear-a11y/engine-static';
import { ENGINE_NAME as VISUAL_ENGINE, rules as visualRules } from '@clear-a11y/engine-visual';

/**
 * The dark colour-scheme pass (#504, `colorSchemes: ["light", "dark"]`): each page view is loaded
 * again with `prefers-color-scheme: dark` emulated, in its default state only, and only the engines
 * whose checks depend on colours run there. Everything here is pure except `emulateColorScheme`.
 */

/** Engines that run in the dark pass: axe-core (solid-background text contrast, 1.4.1 links), real-pixel contrast, and focus visible. */
export const COLOR_SCHEME_ENGINES: readonly string[] = [
  STATIC_ENGINE,
  VISUAL_ENGINE,
  KEYBOARD_ENGINE,
];

/**
 * Success criteria whose outcome can change with the colour scheme: use of colour (links told
 * apart by colour only), text contrast (AA and AAA), non-text contrast, focus visible and focus
 * appearance. Dark-pass findings and passes of other criteria (reflow, target size, focus order,
 * traps...) are dropped: the scheme doesn't change them, and the light pass already reports them.
 */
export const COLOR_SCHEME_WCAG: readonly string[] = [
  '1.4.1',
  '1.4.3',
  '1.4.6',
  '1.4.11',
  '2.4.7',
  '2.4.13',
];

/**
 * Rules that carry one of those criteria but whose outcome doesn't depend on the scheme: focus
 * removed by script (2.4.7 with 2.1.1 and 3.2.1), and forced colors, which replace the page's
 * colours whatever scheme it asks for (its check is also switched off in the dark pass).
 */
export const COLOR_SCHEME_EXCLUDED_RULES: readonly string[] = [
  'keyboard/focus-removed',
  'keyboard/focus-not-visible-forced-colors',
];

/** Whether the config asks for the dark pass. */
export function darkPassEnabled(config: Pick<ClearA11yConfig, 'colorSchemes'>): boolean {
  return config.colorSchemes.includes('dark');
}

/** The engines of `engines` that run in the dark pass, in their order. */
export function colorSchemeEngines(engines: readonly Engine[]): Engine[] {
  return engines.filter((e) => COLOR_SCHEME_ENGINES.includes(e.name));
}

/** Pure: whether a dark-pass finding or pass (its rule and criteria) is kept. */
export function keptInColorScheme(entry: { ruleId: string; wcag: readonly string[] }): boolean {
  return (
    !COLOR_SCHEME_EXCLUDED_RULES.includes(entry.ruleId) &&
    entry.wcag.some((sc) => COLOR_SCHEME_WCAG.includes(sc))
  );
}

const RULE_WCAG = new Map<string, readonly string[]>(
  [...keyboardRules, ...visualRules].map((r: RuleMeta) => [r.id, r.wcag] as const),
);

/**
 * Pure: whether a dark-pass `incompletePages` entry is kept. Entries for the whole page view (no
 * rule id) and for rules the pass keeps stay; entries for a rule whose findings the pass drops
 * (a read cap of click-not-focusable, say) go with them. An unknown rule id is kept, so a gap is
 * never hidden.
 */
export function keptIncompleteInColorScheme(entry: Pick<IncompletePage, 'ruleId'>): boolean {
  if (entry.ruleId === undefined) return true;
  const wcag = RULE_WCAG.get(entry.ruleId);
  return wcag === undefined || keptInColorScheme({ ruleId: entry.ruleId, wcag });
}

/**
 * Pure: the config the engines see in the dark pass. Checks the scheme can't change are switched
 * off so the pass costs less: engine-visual keeps text contrast, non-text contrast and colour-only
 * links, and engine-keyboard keeps its Tab walk and focus-indicator checks without the probes that
 * load the page again (overlays, clicks, hover content) or the forced-colors check. The checks
 * both engines run only in a page's own state (motion, orientation, zoom keys, hover and focus
 * text contrast) don't run either, because the dark pass's state is `color-scheme:dark`.
 */
export function darkPassConfig(config: ClearA11yConfig): ClearA11yConfig {
  return {
    ...config,
    visual: {
      ...config.visual,
      reflow: false,
      textResize: false,
      textSpacing: false,
      targetSize: false,
      targetSizeNarrow: false,
      hover: false,
      motion: false,
      animatedImages: false,
      orientation: false,
    },
    keyboard: {
      ...config.keyboard,
      maxOverlayProbes: 0,
      maxPointerProbes: 0,
      maxHoverContentProbes: 0,
      focusVisibleForcedColorsMaxStops: 0,
    },
  };
}

/** Pure: the dark-pass output the scan keeps (findings, passes and gaps of colour criteria). */
export function keepDarkPass<
  T extends { findings: Finding[]; passes?: PassRecord[]; incompletePages?: IncompletePage[] },
>(out: T): T {
  return {
    ...out,
    findings: out.findings.filter(keptInColorScheme),
    ...(out.passes ? { passes: out.passes.filter(keptInColorScheme) } : {}),
    ...(out.incompletePages
      ? { incompletePages: out.incompletePages.filter(keptIncompleteInColorScheme) }
      : {}),
  };
}

/**
 * Pure: drops a dark-pass finding when the light scheme's default state reported the same rule on
 * the same element, page and viewport with the same message. The message carries what was
 * measured (the ratio and colours of a contrast finding), so the same message means the page
 * looked the same in both schemes: one finding, not two. A different measurement (the dark
 * palette fails differently) keeps both, because each needs its own fix.
 */
export function dropSchemeDuplicates(findings: readonly Finding[]): Finding[] {
  const key = (f: Finding) =>
    JSON.stringify([f.page.url, f.page.viewport, f.ruleId, f.target.selector, f.message]);
  const light = new Set(findings.filter((f) => f.page.state === 'default').map(key));
  return findings.filter((f) => !isColorSchemeState(f.page.state) || !light.has(key(f)));
}

/**
 * Emulates `scheme` on a page before it loads (it lasts across its navigations) and returns a
 * check to run after loading: it throws when the page doesn't match `prefers-color-scheme` for
 * that scheme, so a browser session that can't emulate it is reported instead of scanned light.
 */
export async function emulateColorScheme(
  page: Page,
  scheme: ColorScheme,
): Promise<() => Promise<void>> {
  await page.emulateMedia({ colorScheme: scheme });
  return async () => {
    const applied = await page.evaluate(
      (s) => window.matchMedia(`(prefers-color-scheme: ${s})`).matches,
      scheme,
    );
    if (!applied) throw new Error(`the browser did not apply the ${scheme} colour scheme`);
  };
}
