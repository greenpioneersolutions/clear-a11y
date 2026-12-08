import { incompleteFamiliesField } from '../incomplete-families.js';
import type { RunEventInput } from './event.js';

/** Repo-side pages (lint source files, static Storybook stories) are labelled `repo:...`. */
const isRepoUrl = (url: string): boolean => url.startsWith('repo:');

/**
 * Splits one scan result into its repo-side part (`repo:` pages: source lint, Storybook stories)
 * and its URL part (everything else), so each kind feeds its own finding-lifecycle stream.
 * A part with pages but no findings is still returned (it proves coverage); a part with nothing
 * in it is omitted. The retest block belongs to neither part. `incompleteFamilies` goes to both
 * parts: which side an opt-in family's gap was on is not known, so neither side claims it.
 */
export function splitByTarget(result: RunEventInput): {
  url?: RunEventInput;
  repo?: RunEventInput;
} {
  const part = (repo: boolean): RunEventInput | undefined => {
    const keep = (url: string) => isRepoUrl(url) === repo;
    const pages = result.pages.filter((p) => keep(p.url));
    const findings = result.findings.filter((f) => keep(f.page.url));
    const errors = result.errors.filter((e) => keep(e.url));
    if (!pages.length && !findings.length && !errors.length) return undefined;
    return {
      tool: result.tool,
      finishedAt: result.finishedAt,
      pages,
      errors,
      findings,
      ...incompleteFamiliesField(result.incompleteFamilies),
    };
  };
  const url = part(false);
  const repo = part(true);
  return { ...(url ? { url } : {}), ...(repo ? { repo } : {}) };
}
