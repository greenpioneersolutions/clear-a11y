import {
  familyOfEngine,
  OPT_IN_FAMILIES,
  type IncompletePage,
  type OptInFamily,
  type ScanError,
} from '@clear-a11y/core';

/** Anything with the optional engine hook: a web `Engine` or a `NativeEngine`. */
export interface ReportsIncompleteFamilies {
  incompleteFamilies?(): readonly OptInFamily[];
}

/** Families in `OPT_IN_FAMILIES` order, each once. */
export function orderFamilies(families: Iterable<OptInFamily>): OptInFamily[] {
  const set = new Set(families);
  return OPT_IN_FAMILIES.filter((family) => set.has(family));
}

/** Where engines stopped: failed engines (`errors`) and page views they did not finish. */
export interface EngineStops {
  errors: readonly Pick<ScanError, 'engine'>[];
  incompletePages?: readonly Pick<IncompletePage, 'engine'>[];
}

/**
 * Opt-in families (`ScanResult.incompleteFamilies`, ADR 0026) that were on but did not finish:
 * what each engine's `incompleteFamilies()` hook reports (read once, now), plus the family of
 * every engine that failed outright (`stops.errors`) or left a page view unfinished
 * (`stops.incompletePages`, any reason), by core `familyOfEngine`, plus `also` (families a caller
 * found incomplete some other way, such as the repo PDF layer). Deduped, in `OPT_IN_FAMILIES`
 * order; empty when every family that ran finished.
 *
 * So an opt-in engine's `incompletePages` entry always flags its family too (decision 46): run
 * analytics relies on the family flag, not the entry, for opt-in engines.
 */
export function incompleteFamiliesOf(
  engines: readonly ReportsIncompleteFamilies[],
  stops: EngineStops,
  also: readonly OptInFamily[] = [],
): OptInFamily[] {
  const found: OptInFamily[] = [...also];
  for (const engine of engines) found.push(...(engine.incompleteFamilies?.() ?? []));
  for (const stop of [...stops.errors, ...(stops.incompletePages ?? [])]) {
    const family = familyOfEngine(stop.engine);
    if (family) found.push(family);
  }
  return orderFamilies(found);
}

/** `{ incompleteFamilies }` to spread into a ScanResult, or `{}` when there are none. */
export const incompleteFamiliesField = (
  families: readonly OptInFamily[] | undefined,
): { incompleteFamilies?: OptInFamily[] } =>
  families?.length ? { incompleteFamilies: orderFamilies(families) } : {};
