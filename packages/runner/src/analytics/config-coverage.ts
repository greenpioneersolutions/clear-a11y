import { resolveConfig, type ClearA11yConfig, type OptInFamily } from '@clear-a11y/core';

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
 */
export function optInFromConfig(
  config: Pick<ClearA11yConfig, 'ai' | 'engines' | 'personas'>,
): OptInFamily[] {
  const out: OptInFamily[] = [];
  if (config.ai.provider !== 'none' && config.ai.judges.length === 0) out.push('ai');
  if (config.engines.pdf) out.push('pdf');
  if (allPersonaTasksRun(config)) out.push('persona');
  return out;
}

/**
 * True when the config switches off a check that runs by default: an engine in `engines` (all
 * but `pdf` are on by default) or the accessibility-tree engine's virtual screen reader. Such a
 * run is narrowed to `engines`: a scanned page is not covered for the checks that were off.
 */
export function enginesNarrowedByConfig(config: Pick<ClearA11yConfig, 'engines' | 'at'>): boolean {
  const toggles = config.engines as Record<string, boolean | undefined>;
  return (
    DEFAULT_ON_ENGINES.some((key) => toggles[key] === false) ||
    config.at.virtualScreenReader === false
  );
}
