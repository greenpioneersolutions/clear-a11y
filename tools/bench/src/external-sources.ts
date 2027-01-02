import { join } from 'node:path';

/**
 * External sources whose numbers are reported apart from the external total (#502), with what
 * their numbers measure. Each one is scanned and scored in its own run and written to
 * `<out>/external/<id>/`, so `<out>/external/latest.json` (every other source, and their total)
 * is the same with or without it.
 *
 * `pace`: its expected issues are PACE's automated schema checks, not a person's verdicts, so a
 * score against them is agreement with those checks, not recall against an audit
 * (fixtures/external/pace/SOURCE.md).
 */
export const SEPARATE_SOURCES: Readonly<Record<string, string>> = {
  pace: "Agreement with PACE's schema checks on AI-generated form components: PACE's automated checks, not a human audit, so this is not recall against an audit. Reported separately and not part of the external total.",
};

/** One external run: the sources it scores together and the folder it writes to. */
export interface ExternalRun {
  /** Source ids, in the order given. */
  sources: string[];
  /** Output folder, relative to the benchmark's `--out`. */
  dir: string;
  /** Set for a source reported separately: what its numbers measure. */
  separate?: string;
}

/** True when `--filter` can match a page of this source (pages are `<source id>/<page>`). */
export const filterReaches = (id: string, filter: string | undefined): boolean =>
  !filter || filter.startsWith(`${id}/`) || `${id}/`.startsWith(filter);

/**
 * Pure: the runs of `--suite=external`. The sources that count toward the external total run
 * together and write `external/`, as before; each source in `SEPARATE_SOURCES` runs on its own and
 * writes `external/<id>/`. `--sources` and `--filter` pick which runs happen.
 */
export function planExternalRuns(
  all: readonly string[],
  args: { sources?: readonly string[]; filter?: string },
  separate: Readonly<Record<string, string>> = SEPARATE_SOURCES,
): ExternalRun[] {
  const unknown = (args.sources ?? []).filter((id) => !all.includes(id));
  if (unknown.length)
    throw new Error(`unknown external source(s): ${unknown.join(', ')} (have: ${all.join(', ')})`);
  const picked = all.filter(
    (id) => (!args.sources?.length || args.sources.includes(id)) && filterReaches(id, args.filter),
  );
  const together = picked.filter((id) => !(id in separate));
  return [
    ...(together.length ? [{ sources: together, dir: 'external' }] : []),
    ...picked
      .filter((id) => id in separate)
      .map((id) => ({ sources: [id], dir: join('external', id), separate: separate[id] })),
  ];
}

/**
 * The markdown report of a separately reported source: the external report with a heading and a
 * note that say so, and its total row named for the one source instead of "All external sources".
 */
export function separateSourceMarkdown(md: string, id: string, note: string): string {
  const lines = md.split('\n');
  const title = lines[0]?.startsWith('# ') ? lines[0] : '# Clear A11Y external benchmark';
  const rest = lines[0]?.startsWith('# ') ? lines.slice(1) : lines;
  return [`${title} (${id}, reported separately)`, '', `> ${note}`, ...rest]
    .join('\n')
    .replace('| **All external sources** |', `| **${id} (not in the external total)** |`);
}
