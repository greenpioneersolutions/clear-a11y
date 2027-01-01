import type { Finding, InstanceGroup } from '@clear-a11y/core';
import { isGalleryFinding, skipGallery } from './gallery.js';
import { galleriesOn, representativeOf, reviewGalleries, reviewGroups } from './queue.js';
import type { GroupDecision, GroupMode, ReviewSession, Verdict, VerdictValue } from './schema.js';
import { applyVerdict } from './session.js';

/**
 * Group verdicts (#177): one decision for the same problem repeated across pages and components.
 *
 * Findings that share an instance key (`instanceKey` in `@clear-a11y/core`) form a group. The
 * queue shows the group's representative once ("appears 23 times on 9 pages"); the tester judges
 * it and chooses how the verdict reaches the other instances (`GroupMode`). Each instance still
 * gets its own `Verdict` record pointing to the group decision, so the audit report, calibration
 * and the HTML report's answers stay per finding, and a verdict never changes a finding (ADR 0019).
 *
 * Trust rules:
 * - A verdict the tester gave on an instance itself (a spot-check, or one judged one by one) is
 *   never overwritten by a group decision.
 * - A spot-check that disagrees with the group decision withdraws every applied verdict and puts
 *   the group back in the queue one by one: a disagreement means the key merged instances that
 *   are not the same problem, or the problem differs between them.
 * - Skip never spreads: skipping the representative withdraws an earlier group decision and leaves
 *   the other instances not reviewed.
 * - Verdicts carried from an earlier session (carry.ts) that an earlier group decision applied
 *   keep `group.applied`: a new decision for the group, or a disagreeing spot-check, replaces them;
 *   a skip does not. Carried verdicts the tester gave on the instance itself count as its own.
 */

/** Instances opened to check an "apply to all, spot-check" decision. */
export const SPOT_CHECK_COUNT = 2;
/** Spot-checks are offered from this many instances; with fewer, checking 2 is judging them all. */
export const SPOT_CHECK_MIN_INSTANCES = SPOT_CHECK_COUNT + 2;

/** The modes offered for a group of `instances` findings. */
export function groupModesFor(instances: number): GroupMode[] {
  return instances >= SPOT_CHECK_MIN_INSTANCES
    ? ['all', 'spot-check', 'one-by-one']
    : ['all', 'one-by-one'];
}

/**
 * Picks the instances to spot-check, at random: other pages than the representative's first (a
 * repeated component is most likely to differ there), and different pages from each other.
 */
export function pickSpotChecks(
  candidates: readonly Finding[],
  representativePage: string,
  count = SPOT_CHECK_COUNT,
  random: () => number = Math.random,
): string[] {
  const pool = [...candidates];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    const a = pool[i] as Finding;
    pool[i] = pool[j] as Finding;
    pool[j] = a;
  }
  // Stable sort: the shuffle decides the order within each side.
  pool.sort(
    (a, b) => Number(a.page.url === representativePage) - Number(b.page.url === representativePage),
  );
  const picked: Finding[] = [];
  const pages = new Set<string>();
  for (const f of pool) {
    if (picked.length >= count) break;
    if (pages.has(f.page.url)) continue;
    picked.push(f);
    pages.add(f.page.url);
  }
  for (const f of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(f)) picked.push(f);
  }
  return picked.map((f) => f.id);
}

/**
 * Verdicts without the ones copied from a decision of group `key`. `keepCarried`: keep the ones
 * carried from an earlier session (#178), which no decision in this session made.
 */
function withoutApplied(
  verdicts: ReviewSession['verdicts'],
  key: string,
  keepCarried = false,
): { verdicts: ReviewSession['verdicts']; removed: number } {
  const out: ReviewSession['verdicts'] = {};
  let removed = 0;
  for (const [id, v] of Object.entries(verdicts)) {
    if (v.group?.key === key && v.group.applied && !(keepCarried && v.carried)) removed++;
    else out[id] = v;
  }
  return { verdicts: out, removed };
}

function withoutDecision(session: ReviewSession, key: string, keepCarried = false): ReviewSession {
  const { verdicts } = withoutApplied(session.verdicts, key, keepCarried);
  const { [key]: _dropped, ...groups } = session.groups ?? {};
  return { ...session, verdicts, groups };
}

const VERDICT_WORD: Record<VerdictValue, string> = {
  confirmed: 'Agreed',
  rejected: 'Disagreed',
  skipped: 'Skipped',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export interface DecideInput {
  findingId: string;
  verdict: VerdictValue;
  note?: string;
  /** For a group's representative: how the verdict reaches the others. Default `all`. */
  mode?: GroupMode;
  /** Time on screen for this visit. */
  timeSpentMs?: number;
  now?: Date;
  /** Random numbers in [0, 1) for choosing spot-checks (tests). */
  random?: () => number;
}

export interface DecideResult {
  session: ReviewSession;
  /** What happened to the other instances, for the tester (shown with the next item). */
  notice?: string;
}

/**
 * Records the tester's verdict on a group's representative and applies it to the other
 * instances as `mode` says. Replaces an earlier decision for the group. Pure.
 */
export function applyGroupVerdict(
  session: ReviewSession,
  group: InstanceGroup,
  input: DecideInput,
): DecideResult {
  const key = group.key;
  const representative = group.findings.find((f) => f.id === input.findingId);
  if (!representative) throw new Error(`no finding ${input.findingId} in this group`);
  const now = input.now ?? new Date();
  const { mode: _mode, random: _random, ...verdictInput } = input;
  if (input.verdict === 'skipped') {
    // Skip never spreads: it withdraws this session's group decision, but not the verdicts
    // carried from an earlier session (#178), which no decision of this session made.
    return { session: applyVerdict(withoutDecision(session, key, true), verdictInput) };
  }
  // A new decision replaces the applied verdicts of the group, carried ones included: they are
  // copies of an older decision for the same problem.
  let next = withoutDecision(session, key);
  const mode = input.mode ?? 'all';
  next = applyVerdict(next, { ...verdictInput, group: { key, applied: false } });
  const others = group.findings.filter((f) => f.id !== representative.id);
  // Instances the tester judged on their own keep their verdicts.
  const open = others.filter((f) => !next.verdicts[f.id]);
  const spotChecks =
    mode === 'spot-check'
      ? pickSpotChecks(open, representative.page.url, SPOT_CHECK_COUNT, input.random)
      : [];
  const note = input.note?.trim();
  const decision: GroupDecision = {
    key,
    ruleId: representative.ruleId,
    representative: representative.id,
    verdict: input.verdict,
    ...(note ? { note } : {}),
    mode,
    members: [representative.id, ...others.map((f) => f.id)],
    spotChecks,
    decidedAt: now.toISOString(),
  };
  const verdicts = { ...next.verdicts };
  let applied = 0;
  if (mode !== 'one-by-one') {
    for (const f of open) {
      if (spotChecks.includes(f.id)) continue;
      const v: Verdict = {
        findingId: f.id,
        verdict: input.verdict,
        ...(note ? { note } : {}),
        decidedAt: now.toISOString(),
        timeSpentMs: 0,
        source: 'live',
        group: { key, applied: true },
      };
      verdicts[f.id] = v;
      applied++;
    }
  }
  const word = VERDICT_WORD[input.verdict];
  const kept = others.length - open.length;
  const keptText =
    kept === 0
      ? ''
      : kept === 1
        ? ' The instance you judged on its own keeps your verdict.'
        : ` The ${kept} instances you judged on their own keep your verdicts.`;
  const notice =
    mode === 'one-by-one'
      ? `${word}. The other ${plural(open.length, 'instance')} of this problem are in the queue to judge one by one.${keptText}`
      : mode === 'spot-check'
        ? `${word} for ${plural(applied, 'other instance')}. Next, spot-check ${plural(spotChecks.length, 'more instance')}.${keptText}`
        : `${word} for ${plural(applied, 'other instance')} of this problem.${keptText}`;
  return {
    session: {
      ...next,
      verdicts,
      groups: { ...next.groups, [key]: decision },
    },
    notice,
  };
}

/**
 * Records the verdict on a spot-check. When it differs from the group decision (and is not a
 * skip), every applied verdict of the group is withdrawn and the group is judged one by one.
 */
export function applySpotCheck(
  session: ReviewSession,
  decision: GroupDecision,
  input: DecideInput,
): DecideResult {
  const { mode: _mode, random: _random, ...verdictInput } = input;
  const key = decision.key;
  const next = applyVerdict(session, { ...verdictInput, group: { key, applied: false } });
  if (input.verdict === 'skipped' || input.verdict === decision.verdict) {
    const left = decision.spotChecks.filter((id) => id !== input.findingId && !next.verdicts[id]);
    return {
      session: next,
      notice:
        input.verdict === 'skipped'
          ? 'Spot-check skipped.'
          : `Matches the group decision.${left.length ? ` ${plural(left.length, 'spot-check')} left.` : ''}`,
    };
  }
  const { verdicts, removed } = withoutApplied(next.verdicts, key);
  return {
    session: {
      ...next,
      verdicts,
      groups: {
        ...next.groups,
        [key]: { ...decision, mode: 'one-by-one', overruledBy: input.findingId },
      },
    },
    notice: `This instance differs from the group decision, so the group verdict was withdrawn: the other ${plural(removed, 'instance')} are back in the queue to judge one by one.`,
  };
}

export interface DecideOptions {
  /** `false`: no groups, every finding is decided on its own (as `buildQueue`'s option). */
  groups?: boolean;
  /** Images-of-text galleries (#210), as `buildQueue`'s option. Default: as `groups`. */
  galleries?: boolean;
}

/**
 * Records a verdict on a queued finding: through its group when it is a group's representative
 * or a spot-check, else on its own (pointing to its group when it has one). Pure.
 */
export function decideItem(
  session: ReviewSession,
  input: DecideInput,
  options: DecideOptions = {},
): DecideResult {
  const { mode: _mode, random: _random, ...verdictInput } = input;
  const galleries = galleriesOn(options);
  const target = session.findings.find((f) => f.id === input.findingId);
  if (galleries && target && isGalleryFinding(target)) {
    // A gallery is answered with `applyGalleryAnswer`; a skip skips the whole gallery. Agree or
    // disagree on one image (a client without galleries) speaks for that image only.
    const gallery = reviewGalleries(session).find((g) =>
      g.findings.some((f) => f.id === input.findingId),
    );
    if (gallery && input.verdict === 'skipped') {
      return skipGallery(session, gallery, {
        ...(input.note ? { note: input.note } : {}),
        ...(input.timeSpentMs ? { timeSpentMs: input.timeSpentMs } : {}),
        ...(input.now ? { now: input.now } : {}),
      });
    }
    return {
      session: applyVerdict(session, {
        ...verdictInput,
        ...(gallery ? { group: { key: gallery.key, applied: false } } : {}),
      }),
    };
  }
  if (options.groups === false) return { session: applyVerdict(session, verdictInput) };
  const group = reviewGroups(session, { galleries }).find((g) =>
    g.findings.some((f) => f.id === input.findingId),
  );
  if (!group) return { session: applyVerdict(session, verdictInput) };
  if (input.findingId === representativeOf(group, session)) {
    return applyGroupVerdict(session, group, input);
  }
  const decision = session.groups?.[group.key];
  if (decision?.mode === 'spot-check' && decision.spotChecks.includes(input.findingId)) {
    return applySpotCheck(session, decision, input);
  }
  return {
    session: applyVerdict(session, { ...verdictInput, group: { key: group.key, applied: false } }),
  };
}
