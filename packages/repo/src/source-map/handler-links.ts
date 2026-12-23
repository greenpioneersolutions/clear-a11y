import type { Finding, SourceLocation } from '@clear-a11y/core';
import { attributesFromHtml } from './attributes.js';
import { cluesFromFinding } from './search.js';

/**
 * Connects runtime 3.2.1 and 3.2.2 findings to the handler the repo rules found in source (#397
 * item 4). The runtime rules prove that focusing or changing an element changes the context; the
 * repo rules `repo/context-change/on-focus` and `repo/context-change/on-input` find the handler
 * code that does it. When both point at the same element, the runtime finding keeps its proof,
 * tier and message, takes the handler's file and line as its `source`, and the repo finding is
 * folded into it, the way ADR 0005 merges overlapping rules: one finding, not a proof plus a
 * question. Pure: findings in, findings out; nothing is read from disk.
 */

/** Runtime rule id -> the repo rule that finds the same change of context in source. */
export const HANDLER_RULE_PAIRS: Readonly<Record<string, string>> = {
  'keyboard/context-change-on-focus': 'repo/context-change/on-focus',
  'states/context-change-on-input': 'repo/context-change/on-input',
};

const REPO_RULES = new Set(Object.values(HANDLER_RULE_PAIRS));

/**
 * Most lines an opening tag spans in source (one attribute per line). A runtime element mapped to
 * a line inside that span (its `id="…"` line) still matches the element the repo rule reported at
 * the tag's first line, if the id, test id or a class agrees.
 */
export const TAG_SPAN_LINES = 15;

/** How a runtime finding was matched to the repo finding on the same element. */
export type HandlerMatchStrategy = 'element-line' | 'element-span' | 'element-id';

export interface HandlerMatch {
  repo: Finding;
  strategy: HandlerMatchStrategy;
  confidence: number;
}

/** Confidence of a match when the runtime element's line came from a mapping candidate only. */
const CANDIDATE_CONFIDENCE = 0.85;
/** Confidence of a match by an id or test id that one repo finding of the pair has. */
const ID_CONFIDENCE = 0.9;
/** Most source candidates read from a runtime finding (mapFindingsToSource keeps three). */
const MAX_CANDIDATES = 3;

interface Spot {
  file: string;
  line: number;
  confidence: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Where the runtime finding's element is in source: its `source`, else its mapping candidates. */
function spotsOf(f: Finding): Spot[] {
  const data = f.evidence.data ?? {};
  const spots: Spot[] = [];
  if (f.source) {
    const match = isRecord(data['sourceMatch']) ? data['sourceMatch'] : {};
    // The story file is where a story is written, and a CSS rule's line is in a stylesheet:
    // neither is the element, so there's no line to match.
    if (match['strategy'] !== 'story-file' && match['strategy'] !== 'css-rule') {
      const c = typeof match['confidence'] === 'number' ? match['confidence'] : 1;
      spots.push({ file: f.source.file, line: f.source.line, confidence: c });
    }
  }
  const candidates = Array.isArray(data['sourceCandidates']) ? data['sourceCandidates'] : [];
  for (const c of candidates.slice(0, MAX_CANDIDATES)) {
    if (!isRecord(c) || typeof c['file'] !== 'string' || typeof c['line'] !== 'number') continue;
    spots.push({ file: c['file'], line: c['line'], confidence: CANDIDATE_CONFIDENCE });
  }
  return spots;
}

/** Literal id, test id and classes of a repo finding's element (from its selector and snippet). */
function repoAttributes(repo: Finding): { ids: Set<string>; classes: Set<string> } {
  const attrs = {
    ...attributesFromHtml(repo.target.selector),
    ...attributesFromHtml(repo.evidence.html),
  };
  const ids = new Set<string>();
  for (const name of ['id', 'data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa']) {
    const v = attrs[name];
    // Truncated values (`…`) and bound values can't be compared.
    if (v && !v.includes('…') && !v.includes('{')) ids.add(v);
  }
  const classes = new Set<string>();
  // attributesFromHtml lowercases names: JSX `className` is `classname`.
  for (const name of ['class', 'classname'])
    for (const c of (attrs[name] ?? '').split(/\s+/)) if (c && !c.includes('…')) classes.add(c);
  return { ids, classes };
}

/** True when the runtime element's id, test id or a class is on the repo finding's element. */
function sameElementClues(runtime: Finding, repo: Finding): boolean {
  const clues = cluesFromFinding(runtime);
  const { ids, classes } = repoAttributes(repo);
  if (clues.id && ids.has(clues.id)) return true;
  if (clues.testId && ids.has(clues.testId)) return true;
  return clues.classes.some((c) => classes.has(c));
}

/**
 * The repo finding (of the paired rule) on the same element as a runtime finding, or undefined.
 * In order:
 * 1. `element-line`: the runtime element maps to the line the repo rule reported the element at.
 * 2. `element-span`: it maps to a line just below (inside a multi-line opening tag), and the
 *    nearest repo element at or above it has the same id, test id or a class.
 * 3. `element-id`: exactly one repo finding of the pair has the runtime element's id or test id.
 * Never guesses: two candidates that fit equally well give no match.
 */
export function matchHandler(
  runtime: Finding,
  repoFindings: readonly Finding[],
): HandlerMatch | undefined {
  const pair = HANDLER_RULE_PAIRS[runtime.ruleId];
  if (!pair) return undefined;
  const candidates = repoFindings.filter((r) => r.ruleId === pair && r.source);
  if (!candidates.length) return undefined;
  const spots = spotsOf(runtime);
  for (const spot of spots) {
    const exact = candidates.filter(
      (r) => r.source?.file === spot.file && r.source.line === spot.line,
    );
    if (exact.length === 1 && exact[0])
      return { repo: exact[0], strategy: 'element-line', confidence: spot.confidence };
  }
  for (const spot of spots) {
    let nearest: Finding[] = [];
    let nearestLine = -1;
    for (const r of candidates) {
      const line = r.source?.line ?? 0;
      if (r.source?.file !== spot.file || line > spot.line || spot.line - line > TAG_SPAN_LINES)
        continue;
      if (line > nearestLine) {
        nearest = [r];
        nearestLine = line;
      } else if (line === nearestLine) nearest.push(r);
    }
    const [only] = nearest;
    if (nearest.length === 1 && only && sameElementClues(runtime, only))
      return {
        repo: only,
        strategy: 'element-span',
        confidence: Math.max(spot.confidence, ID_CONFIDENCE),
      };
  }
  const clues = cluesFromFinding(runtime);
  const keys = [clues.id, clues.testId].filter((k): k is string => !!k);
  if (!keys.length) return undefined;
  const byId = candidates.filter((r) => {
    const { ids } = repoAttributes(r);
    return keys.some((k) => ids.has(k));
  });
  if (byId.length === 1 && byId[0])
    return { repo: byId[0], strategy: 'element-id', confidence: ID_CONFIDENCE };
  return undefined;
}

/** The handler's location from a repo finding: its `handlerFile`/`handlerLine`, else the element. */
export function handlerSource(repo: Finding): SourceLocation | undefined {
  if (!repo.source) return undefined;
  const data = repo.evidence.data ?? {};
  const line = data['handlerLine'];
  const file = typeof data['handlerFile'] === 'string' ? data['handlerFile'] : repo.source.file;
  if (typeof line !== 'number' || line < 1) return repo.source;
  const sameFile = file === repo.source.file;
  return {
    file,
    line,
    ...(sameFile && repo.source.component ? { component: repo.source.component } : {}),
  };
}

/** The runtime finding with the handler as its source and the repo finding folded in. */
function linked(runtime: Finding, match: HandlerMatch): Finding {
  const { repo } = match;
  const source = handlerSource(repo) ?? runtime.source;
  const data = runtime.evidence.data ?? {};
  const repoData = repo.evidence.data ?? {};
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const already = strings(data['alsoReportedBy']);
  const handler = {
    ...(source ? { file: source.file, line: source.line } : {}),
    ...(typeof repoData['change'] === 'string' ? { change: repoData['change'] } : {}),
    ...(typeof repoData['code'] === 'string' ? { code: repoData['code'] } : {}),
    ruleId: repo.ruleId,
    element: repo.source,
  };
  return {
    ...runtime,
    wcag: [...new Set([...runtime.wcag, ...repo.wcag])],
    ...(source ? { source } : {}),
    evidence: {
      ...runtime.evidence,
      data: {
        ...data,
        alsoReportedBy: [...new Set([...already, repo.ruleId])],
        // Ids of the findings folded into this one, so a retest or a run diff against a report
        // that still had the repo finding sees it as still reported, not fixed.
        foldedIds: [...new Set([...strings(data['foldedIds']), repo.id])],
        handler,
        ...(runtime.source ? { elementSource: runtime.source } : {}),
        sourceMatch: {
          strategy: 'handler',
          match: match.strategy,
          confidence: match.confidence,
        },
      },
    },
  };
}

/**
 * Links every runtime `keyboard/context-change-on-focus` and `states/context-change-on-input`
 * finding to the repo finding of the paired rule on the same element (see `matchHandler`). A
 * linked runtime finding gets the handler's file and line as `source` (the element's own source
 * moves to `evidence.data.elementSource`), `evidence.data.handler` and the repo rule in
 * `evidence.data.alsoReportedBy` (its id in `evidence.data.foldedIds`); the repo finding is dropped. Its id, rule id, engine, tier,
 * message and fix stay its own, so no tier is raised. Everything else passes through unchanged,
 * in order. Run it on a repo scan's static and runtime findings together, after
 * `mapFindingsToSource`.
 */
export function linkHandlerSources(findings: readonly Finding[]): Finding[] {
  const repoFindings = findings.filter((f) => REPO_RULES.has(f.ruleId));
  if (!repoFindings.length) return [...findings];
  const folded = new Set<Finding>();
  const out = findings.map((f) => {
    if (!HANDLER_RULE_PAIRS[f.ruleId]) return f;
    const match = matchHandler(f, repoFindings);
    if (!match) return f;
    folded.add(match.repo);
    return linked(f, match);
  });
  return out.filter((f) => !folded.has(f));
}
