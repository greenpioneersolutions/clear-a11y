import { isAiEngine, type ExpectedPage, type Finding, type Tier } from '@clear-a11y/core';
import { selectorsMatch } from '@clear-a11y/runner';

/**
 * The target-size disagreement list (#562, prep for the adjudicated head-to-head in #502): the
 * targets where axe-core's `target-size` and engine-visual's `visual/target-size` disagree, one
 * reporting the target and the other not, on the same page view and selector. A list for a person
 * to judge: no verdicts, and it never changes the benchmark's scores.
 *
 * It reads the benchmark's final findings. The runner merges the two rules' findings on the same
 * element into one (`mergeOverlappingRules`, which names the dropped rule in
 * `evidence.data.alsoReportedBy`), so:
 * - a `visual/target-size` finding without `static/target-size` in `alsoReportedBy`: visual only;
 * - a `static/target-size` finding left on its own: axe-core only;
 * - either one naming the other: both agree (counted, not listed).
 */

export const AXE_TARGET_SIZE = 'static/target-size';
export const VISUAL_TARGET_SIZE = 'visual/target-size';

/** What one rule said about a target: reported it, didn't, or can't tell from the findings. */
export type TargetVerdict = 'reported' | 'not reported' | 'unknown';

export interface TargetSizeDisagreement {
  page: string;
  state: string;
  viewport: string;
  selector: string;
  name?: string;
  axeCore: TargetVerdict;
  visual: TargetVerdict;
  /** Tier of the finding that reported the target. */
  tier: Tier;
  /** Width and height in CSS px, when the finding measured them. */
  size?: { width: number; height: number };
  /** engine-visual's reason for its tier (`measured`, `default-size`, `listener-only`, ...). */
  reason?: string;
  /** What the seeded expected files say about the target, when they were given. */
  expected?: 'barrier' | 'correct-pattern page' | 'not listed';
}

export interface TargetSizeDisagreementList {
  /** Pages whose findings were read. */
  pages: number;
  /** Targets both rules reported (merged into one finding). */
  agreed: number;
  axeOnly: number;
  visualOnly: number;
  /** Targets in a grouped default-size question that axe-core reported some of: per target unknown. */
  unknown: number;
  /** Targets a grouped default-size question counts but doesn't list (past its first 20). */
  unlisted: number;
  disagreements: TargetSizeDisagreement[];
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Rule ids a merged finding names in `evidence.data.alsoReportedBy`. */
export function alsoReportedBy(f: Pick<Finding, 'evidence'>): string[] {
  const also = f.evidence.data?.['alsoReportedBy'];
  return Array.isArray(also) ? also.filter((r): r is string => typeof r === 'string') : [];
}

function sizeOf(
  data: Record<string, unknown> | undefined,
): { width: number; height: number } | undefined {
  const w = data?.['width'];
  const h = data?.['height'];
  return typeof w === 'number' && typeof h === 'number' ? { width: w, height: h } : undefined;
}

interface Target {
  selector: string;
  name?: string;
  size?: { width: number; height: number };
}

/**
 * The targets a `visual/target-size` finding is about: its own target, or each target listed in a
 * grouped default-size question (`evidence.data.targets`), with how many it counts but doesn't list.
 */
export function targetsOf(f: Finding): { targets: Target[]; unlisted: number } {
  const data = f.evidence.data;
  const listed = data?.['targets'];
  if (Array.isArray(listed) && listed.length) {
    const targets = listed.flatMap((t): Target[] => {
      if (!isRecord(t) || typeof t['selector'] !== 'string') return [];
      const size = sizeOf(t);
      return [
        {
          selector: t['selector'],
          ...(typeof t['name'] === 'string' ? { name: t['name'] } : {}),
          ...(size ? { size } : {}),
        },
      ];
    });
    const count = data?.['targetCount'];
    return {
      targets,
      unlisted: typeof count === 'number' ? Math.max(0, count - targets.length) : 0,
    };
  }
  const size = sizeOf(data);
  return {
    targets: [
      {
        selector: f.target.selector,
        ...(f.target.name ? { name: f.target.name } : {}),
        ...(size ? { size } : {}),
      },
    ],
    unlisted: 0,
  };
}

function expectedFor(
  page: ExpectedPage | undefined,
  state: string,
  selector: string,
): TargetSizeDisagreement['expected'] {
  if (!page) return 'not listed';
  if (page.correctPattern) return 'correct-pattern page';
  const listed = page.issues.some(
    (i) =>
      i.wcag.includes('2.5.8') &&
      (!i.state || state.includes(i.state)) &&
      selectorsMatch(selector, i.selector),
  );
  return listed ? 'barrier' : 'not listed';
}

const entriesOf = (
  byPage: ReadonlyMap<string, readonly Finding[]> | Readonly<Record<string, readonly Finding[]>>,
): Array<[string, readonly Finding[]]> =>
  byPage instanceof Map
    ? [...byPage.entries()]
    : Object.entries(byPage as Record<string, readonly Finding[]>);

/**
 * Pairs the two target-size rules' findings by page, state, viewport and selector and lists the
 * targets only one of them reported. Pure. With `expected` (the seeded pages), each entry says
 * whether the target is a listed barrier, on a correct-pattern page, or neither.
 */
export function listTargetSizeDisagreements(
  findingsByPage:
    ReadonlyMap<string, readonly Finding[]> | Readonly<Record<string, readonly Finding[]>>,
  expected?: readonly ExpectedPage[],
): TargetSizeDisagreementList {
  const pagesByPath = new Map((expected ?? []).map((p) => [p.page, p]));
  const seen = new Set<string>();
  const out: TargetSizeDisagreementList = {
    pages: 0,
    agreed: 0,
    axeOnly: 0,
    visualOnly: 0,
    unknown: 0,
    unlisted: 0,
    disagreements: [],
  };
  for (const [page, findings] of entriesOf(findingsByPage)) {
    out.pages++;
    for (const f of findings) {
      if (isAiEngine(f.engine)) continue;
      if (f.ruleId !== AXE_TARGET_SIZE && f.ruleId !== VISUAL_TARGET_SIZE) continue;
      const also = alsoReportedBy(f);
      const { state, viewport } = f.page;
      const add = (t: Target, axeCore: TargetVerdict, visual: TargetVerdict) => {
        const key = JSON.stringify([page, state, viewport, t.selector]);
        if (seen.has(key)) return;
        seen.add(key);
        if (axeCore === 'reported' && visual === 'reported') {
          out.agreed++;
          return;
        }
        if (axeCore === 'unknown') out.unknown++;
        else if (axeCore === 'reported') out.axeOnly++;
        else out.visualOnly++;
        const reason = f.ruleId === VISUAL_TARGET_SIZE ? f.evidence.data?.['reason'] : undefined;
        out.disagreements.push({
          page,
          state,
          viewport,
          selector: t.selector,
          ...(t.name ? { name: t.name } : {}),
          axeCore,
          visual,
          tier: f.tier,
          ...(t.size ? { size: t.size } : {}),
          ...(typeof reason === 'string' ? { reason } : {}),
          ...(expected ? { expected: expectedFor(pagesByPath.get(page), state, t.selector) } : {}),
        });
      };
      if (f.ruleId === AXE_TARGET_SIZE) {
        const target = targetsOf(f).targets[0] as Target;
        add(target, 'reported', also.includes(VISUAL_TARGET_SIZE) ? 'reported' : 'not reported');
        continue;
      }
      const { targets, unlisted } = targetsOf(f);
      out.unlisted += unlisted;
      const grouped = Array.isArray(f.evidence.data?.['targets']);
      const axe: TargetVerdict = also.includes(AXE_TARGET_SIZE)
        ? grouped
          ? 'unknown'
          : 'reported'
        : 'not reported';
      for (const t of targets) add(t, axe, 'reported');
    }
  }
  out.disagreements.sort(
    (a, b) =>
      a.page.localeCompare(b.page) ||
      a.state.localeCompare(b.state) ||
      a.viewport.localeCompare(b.viewport) ||
      a.selector.localeCompare(b.selector),
  );
  return out;
}

/** Markdown-safe table cell: backslashes escaped first, then pipes; no backticks or line breaks. */
export const cell = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/[`\r\n]+/g, ' ')
    .replace(/\|/g, '\\|');

export const TARGET_SIZE_DISAGREEMENTS_NOTE =
  "Targets where axe-core's `target-size` (`static/target-size`) and engine-visual's `visual/target-size` disagree: one reported the target and the other didn't, on the same page, state, viewport and selector. It is a list for a person to judge (#502), with no verdicts, and it doesn't change the benchmark's scores. Both rules reporting a target is counted as agreement and not listed. Not in this list: axe-core findings that engine-visual measured and passed (a click area of at least 24 by 24 CSS px, or an exception), because the runner resolves those before the benchmark sees them (ADR 0034). A grouped default-size question that also names axe-core can't say which of its targets axe reported, so those targets are listed as unknown.";

export function targetSizeDisagreementsToMarkdown(list: TargetSizeDisagreementList): string {
  const lines = [
    '# Target size: where axe-core and engine-visual disagree',
    '',
    TARGET_SIZE_DISAGREEMENTS_NOTE,
    '',
    `Pages read: ${list.pages} · both reported: ${list.agreed} · axe-core only: ${list.axeOnly} · ` +
      `engine-visual only: ${list.visualOnly} · unknown: ${list.unknown}` +
      (list.unlisted ? ` · counted but not listed in grouped questions: ${list.unlisted}` : ''),
    '',
  ];
  if (!list.disagreements.length) return [...lines, 'No disagreements.', ''].join('\n');
  const showExpected = list.disagreements.some((d) => d.expected);
  lines.push(
    `| Page | State | Viewport | Selector | axe-core | engine-visual | Tier | Size (CSS px) | Reason |${showExpected ? ' Expected files |' : ''}`,
    `|---|---|---|---|---|---|---|---|---|${showExpected ? '---|' : ''}`,
  );
  for (const d of list.disagreements) {
    const cells = [
      cell(d.page),
      cell(d.state),
      cell(d.viewport),
      `\`${cell(d.selector)}\``,
      d.axeCore,
      d.visual,
      d.tier,
      d.size ? `${Math.round(d.size.width)} × ${Math.round(d.size.height)}` : '',
      d.reason ? cell(d.reason) : '',
      ...(showExpected ? [d.expected ?? ''] : []),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return [...lines, ''].join('\n');
}

/** One console line for the list. */
export const targetSizeDisagreementsLine = (list: TargetSizeDisagreementList) =>
  `Target size disagreements (for review, not scored): axe-core only ${list.axeOnly} · ` +
  `engine-visual only ${list.visualOnly} · unknown ${list.unknown} · both ${list.agreed}`;
