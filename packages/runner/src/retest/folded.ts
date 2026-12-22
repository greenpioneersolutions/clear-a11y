import { foldedIdsOf, SOURCE_LINE_TOLERANCE, type Finding } from '@clear-a11y/core';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The repo rule and element a runtime finding's `evidence.data.handler` says it folded in. */
function handlerElement(f: Finding): { ruleId: string; file: string; line: number } | undefined {
  const h = f.evidence.data?.['handler'];
  if (!isRecord(h) || typeof h['ruleId'] !== 'string' || !isRecord(h['element'])) return undefined;
  const { file, line } = h['element'];
  return typeof file === 'string' && typeof line === 'number'
    ? { ruleId: h['ruleId'], file, line }
    : undefined;
}

/**
 * The current finding that holds a previous source finding folded in, or undefined. A repo scan
 * that runs the app folds the repo rule's finding on an element (`repo/context-change/on-input`,
 * `on-focus`) into the runtime finding that proves the same change of context
 * (`linkHandlerSources` in `@clear-a11y/repo`), so a report from before the fold has a finding
 * the new report no longer lists on its own. Found by id (`evidence.data.foldedIds`), else by
 * `evidence.data.handler`: the same repo rule on the same file, the element's line within
 * `SOURCE_LINE_TOLERANCE` (the closest wins), for an element whose id changed with an edit.
 */
export function foldedInto(previous: Finding, current: readonly Finding[]): Finding | undefined {
  const byId = current.find((c) => foldedIdsOf(c).includes(previous.id));
  if (byId || !previous.source) return byId;
  let best: Finding | undefined;
  let bestDistance = Infinity;
  for (const c of current) {
    const h = handlerElement(c);
    if (!h || h.ruleId !== previous.ruleId || h.file !== previous.source.file) continue;
    const d = Math.abs(h.line - previous.source.line);
    if (d <= SOURCE_LINE_TOLERANCE && d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}
