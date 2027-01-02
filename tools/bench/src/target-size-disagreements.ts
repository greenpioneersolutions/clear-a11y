import { isAiEngine, type ExpectedPage, type Finding, type Tier } from '@clear-a11y/core';
import { selectorsMatch, type SettledTargetSize } from '@clear-a11y/runner';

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
 *
 * It also reads the axe-core findings engine-visual measured and passed: the runner resolves them
 * before scoring (ADR 0034) and keeps a record of each (`settledTargetSizes`). Those are listed
 * with engine-visual `passed`, the measured size and engine-visual's reason.
 */

export const AXE_TARGET_SIZE = 'static/target-size';
export const VISUAL_TARGET_SIZE = 'visual/target-size';

/**
 * What one rule said about a target: reported it, didn't, can't tell from the findings, or (for
 * engine-visual) measured it and passed it, which resolved axe-core's finding (ADR 0034).
 */
export type TargetVerdict = 'reported' | 'not reported' | 'unknown' | 'passed';

export interface TargetSizeDisagreement {
  page: string;
  state: string;
  viewport: string;
  selector: string;
  name?: string;
  axeCore: TargetVerdict;
  visual: TargetVerdict;
  /** Tier of the finding that reported the target (axe-core's, for a resolved one). */
  tier: Tier;
  /** Width and height in CSS px, when the finding (or engine-visual's pass) measured them. */
  size?: { width: number; height: number };
  /** For a resolved target: the area that takes the click, when engine-visual measured one. */
  hitArea?: { width: number; height: number };
  /**
   * engine-visual's reason: for its tier (`measured`, `default-size`, `listener-only`, ...), or for
   * its pass on a resolved target (`hit-area`, `spacing`, `inline`, `user-agent`, `equivalent-href`).
   */
  reason?: string;
  /** For a resolved `equivalent-href` target: the passing control that goes to the same address. */
  equivalent?: string;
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
  /** axe-core reported, engine-visual measured and passed: resolved before scoring (ADR 0034). */
  resolved: number;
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

/** Lists keyed by page, as a map or a plain object (a shard file's JSON). */
export type ByPage<T> = ReadonlyMap<string, readonly T[]> | Readonly<Record<string, readonly T[]>>;

const entriesOf = <T>(byPage: ByPage<T>): Array<[string, readonly T[]]> =>
  byPage instanceof Map
    ? [...(byPage as ReadonlyMap<string, readonly T[]>).entries()]
    : Object.entries(byPage as Record<string, readonly T[]>);

/**
 * Pairs the two target-size rules' findings by page, state, viewport and selector and lists the
 * targets only one of them reported. Pure. With `expected` (the seeded pages, or an external
 * suite's pages), each entry says whether the target is a listed barrier, on a correct-pattern
 * page, or neither. With `settled` (the runner's record of axe-core findings an engine-visual pass
 * resolved, keyed by page like the findings), each of those targets is listed with engine-visual
 * `passed`.
 */
export function listTargetSizeDisagreements(
  findingsByPage: ByPage<Finding>,
  expected?: readonly ExpectedPage[],
  settled?: ByPage<SettledTargetSize>,
): TargetSizeDisagreementList {
  const pagesByPath = new Map((expected ?? []).map((p) => [p.page, p]));
  const seen = new Set<string>();
  const out: TargetSizeDisagreementList = {
    pages: 0,
    agreed: 0,
    axeOnly: 0,
    visualOnly: 0,
    resolved: 0,
    unknown: 0,
    unlisted: 0,
    disagreements: [],
  };
  const pagesRead = new Set<string>();
  for (const [page, findings] of entriesOf(findingsByPage)) {
    pagesRead.add(page);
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
  for (const [page, records] of entriesOf(settled ?? {})) {
    pagesRead.add(page);
    for (const r of records) {
      const key = JSON.stringify([page, r.state, r.viewport, r.selector]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.resolved++;
      out.disagreements.push({
        page,
        state: r.state,
        viewport: r.viewport,
        selector: r.selector,
        ...(r.name ? { name: r.name } : {}),
        axeCore: 'reported',
        visual: 'passed',
        tier: r.tier,
        ...(r.size ? { size: r.size } : {}),
        ...(r.hitArea ? { hitArea: r.hitArea } : {}),
        reason: r.reason,
        ...(r.equivalent ? { equivalent: r.equivalent } : {}),
        ...(expected ? { expected: expectedFor(pagesByPath.get(page), r.state, r.selector) } : {}),
      });
    }
  }
  out.pages = pagesRead.size;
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
  "Targets where axe-core's `target-size` (`static/target-size`) and engine-visual's `visual/target-size` disagree: one reported the target and the other didn't, on the same page, state, viewport and selector. It is a list for a person to judge (#502), with no verdicts, and it doesn't change the benchmark's scores. Both rules reporting a target is counted as agreement and not listed. A grouped default-size question that also names axe-core can't say which of its targets axe reported, so those targets are listed as unknown.";

export const TARGET_SIZE_RESOLVED_NOTE =
  "axe-core reported these targets, and engine-visual measured them and passed them: a click area of at least 24 by 24 CSS px, the spacing test, the inline or user-agent exception, or a link to the same address that is large enough. The runner resolves axe-core's finding on such a target before the benchmark scores anything (ADR 0034), so it is in no score; the runner keeps a record of each for this list. The tier is axe-core's. The size is the element's own box; the click area is the larger area that takes the click, when engine-visual measured one.";

/** engine-visual's pass reasons in words, for the resolved table. */
const PASS_REASON_WORDS: Readonly<Record<string, string>> = {
  'hit-area': 'click area measured 24 × 24 or more',
  spacing: 'spacing exception: its 24 px circle touches no other target',
  inline: 'inline exception',
  'user-agent': 'user-agent exception',
  'equivalent-href': 'equivalent: a large enough link to the same address',
};

/** engine-visual's reason for a pass, in words, with the reason code. Markdown-safe. */
export function passReasonText(reason: string | undefined, equivalent?: string): string {
  if (!reason) return '';
  const words = Object.hasOwn(PASS_REASON_WORDS, reason) ? PASS_REASON_WORDS[reason] : undefined;
  const text = cell(words ? `${words} (${reason})` : reason);
  return equivalent ? `${text}, \`${cell(equivalent)}\`` : text;
}

const px = (s: { width: number; height: number } | undefined) =>
  s ? `${Math.round(s.width)} × ${Math.round(s.height)}` : '';

export function targetSizeDisagreementsToMarkdown(list: TargetSizeDisagreementList): string {
  const lines = [
    '# Target size: where axe-core and engine-visual disagree',
    '',
    TARGET_SIZE_DISAGREEMENTS_NOTE,
    '',
    `Pages read: ${list.pages} · both reported: ${list.agreed} · axe-core only: ${list.axeOnly} · ` +
      `engine-visual only: ${list.visualOnly} · ` +
      `axe-core reported, engine-visual passed (resolved): ${list.resolved} · unknown: ${list.unknown}` +
      (list.unlisted ? ` · counted but not listed in grouped questions: ${list.unlisted}` : ''),
    '',
  ];
  if (!list.disagreements.length) return [...lines, 'No disagreements.', ''].join('\n');
  const showExpected = list.disagreements.some((d) => d.expected);
  const reported = list.disagreements.filter((d) => d.visual !== 'passed');
  const resolved = list.disagreements.filter((d) => d.visual === 'passed');
  if (reported.length) {
    lines.push(
      `| Page | State | Viewport | Selector | axe-core | engine-visual | Tier | Size (CSS px) | Reason |${showExpected ? ' Expected files |' : ''}`,
      `|---|---|---|---|---|---|---|---|---|${showExpected ? '---|' : ''}`,
    );
    for (const d of reported) {
      const cells = [
        cell(d.page),
        cell(d.state),
        cell(d.viewport),
        `\`${cell(d.selector)}\``,
        d.axeCore,
        d.visual,
        d.tier,
        px(d.size),
        d.reason ? cell(d.reason) : '',
        ...(showExpected ? [d.expected ?? ''] : []),
      ];
      lines.push(`| ${cells.join(' | ')} |`);
    }
    lines.push('');
  }
  if (resolved.length) {
    lines.push(
      '## axe-core reported, engine-visual measured and passed (resolved)',
      '',
      TARGET_SIZE_RESOLVED_NOTE,
      '',
      `| Page | State | Viewport | Selector | axe-core tier | Size (CSS px) | Click area (CSS px) | Reason |${showExpected ? ' Expected files |' : ''}`,
      `|---|---|---|---|---|---|---|---|${showExpected ? '---|' : ''}`,
    );
    for (const d of resolved) {
      const cells = [
        cell(d.page),
        cell(d.state),
        cell(d.viewport),
        `\`${cell(d.selector)}\``,
        d.tier,
        px(d.size),
        px(d.hitArea),
        passReasonText(d.reason, d.equivalent),
        ...(showExpected ? [d.expected ?? ''] : []),
      ];
      lines.push(`| ${cells.join(' | ')} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** One console line for the list. */
export const targetSizeDisagreementsLine = (list: TargetSizeDisagreementList) =>
  `Target size disagreements (for review, not scored): axe-core only ${list.axeOnly} · ` +
  `engine-visual only ${list.visualOnly} · axe-core reported, engine-visual passed ${list.resolved} · ` +
  `unknown ${list.unknown} · both ${list.agreed}`;
