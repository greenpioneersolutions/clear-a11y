import { OPT_IN_FAMILIES, type OptInFamily, type ScanError } from '@clear-a11y/core';

/** Anything with the optional engine hook: a web `Engine` or a `NativeEngine`. */
export interface ReportsIncompleteFamilies {
  incompleteFamilies?(): readonly OptInFamily[];
}

/**
 * The opt-in family a failing engine belongs to, from its name: `engine-pdf` (or `pdf`) for PDF
 * checks, `ai*` (`ai-judges`, `ai-native-label-quality`) for AI judges, `persona*` for persona
 * agents. Undefined for every other engine.
 */
export function familyOfEngine(engine: string): OptInFamily | undefined {
  if (engine === 'engine-pdf' || engine === 'pdf') return 'pdf';
  if (engine.startsWith('ai')) return 'ai';
  if (engine.startsWith('persona')) return 'persona';
  return undefined;
}

/** Families in `OPT_IN_FAMILIES` order, each once. */
export function orderFamilies(families: Iterable<OptInFamily>): OptInFamily[] {
  const set = new Set(families);
  return OPT_IN_FAMILIES.filter((family) => set.has(family));
}

/**
 * Opt-in families (`ScanResult.incompleteFamilies`, ADR 0026) that were on but did not finish:
 * what each engine's `incompleteFamilies()` hook reports (read once, now), plus the family of every
 * engine that failed outright (`errors`), plus `also` (families a caller found incomplete some
 * other way, such as the repo PDF layer). Deduped, in `OPT_IN_FAMILIES` order; empty when every
 * family that ran finished.
 */
export function incompleteFamiliesOf(
  engines: readonly ReportsIncompleteFamilies[],
  errors: readonly Pick<ScanError, 'engine'>[],
  also: readonly OptInFamily[] = [],
): OptInFamily[] {
  const found: OptInFamily[] = [...also];
  for (const engine of engines) found.push(...(engine.incompleteFamilies?.() ?? []));
  for (const error of errors) {
    const family = familyOfEngine(error.engine);
    if (family) found.push(family);
  }
  return orderFamilies(found);
}

/** `{ incompleteFamilies }` to spread into a ScanResult, or `{}` when there are none. */
export const incompleteFamiliesField = (
  families: readonly OptInFamily[] | undefined,
): { incompleteFamilies?: OptInFamily[] } =>
  families?.length ? { incompleteFamilies: orderFamilies(families) } : {};
