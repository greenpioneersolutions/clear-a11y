import {
  applyTierPolicy,
  compareTiers,
  isAiEngine,
  isColorSchemeState,
  type Finding,
  type PassRecord,
  type ResolvedFinding,
} from '@clear-a11y/core';

/** Removes exact duplicates (same stable id), applies the tier policy and sorts by severity. */
export function finalizeFindings(findings: readonly Finding[]): Finding[] {
  const byId = new Map<string, Finding>();
  for (const f of findings) {
    const prev = byId.get(f.id);
    if (!prev || f.confidence > prev.confidence) byId.set(f.id, f);
  }
  return applyTierPolicy([...byId.values()]).sort(
    (a, b) =>
      compareTiers(a.tier, b.tier) ||
      a.page.url.localeCompare(b.page.url) ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.target.selector.localeCompare(b.target.selector),
  );
}

/**
 * Rules in different engines that detect the same barrier on the same element. Within a group,
 * findings on the same page, state, viewport and selector are one issue, not one per engine.
 * The first rule of a group is preferred when tier and confidence are equal.
 *
 * - axe-core 4.14 runs `label-content-name-mismatch` by default (it is tagged wcag21a), and
 *   engine-at's `at/label-in-name` checks the same 2.5.3 requirement from the accessibility tree.
 *   engine-voice's `voice/no-match` finds it too when the visible label is what a user says.
 * - `at/role-missing` and `voice/non-actionable-match` (or `voice/hidden-from-numbers`, its
 *   counterpart for elements with no text) both report a clickable element the accessibility
 *   tree doesn't expose as a control (4.1.2). `keyboard/click-not-focusable` on the
 *   same element is a different barrier (2.1.1, Tab never reaches it), so it is not in the group.
 * - axe-core's `link-in-text-block` and engine-visual's `visual/link-color-only` both report a
 *   link in a sentence that only a color under 3:1 against the text sets apart (1.4.1, F73).
 *   axe's rule comes first so its finding id stays the same when both agree.
 * - axe-core's `target-size` (run by default, tagged wcag22aa) and engine-visual's
 *   `visual/target-size` both report a pointer target under 24 by 24 CSS px that fails the 2.5.8
 *   spacing test. Both use the shared selector helper, so they land on the same selector.
 *   engine-visual comes first, and it settles the group (`SETTLING_RULES`, ADR 0034): it
 *   measures the area that takes the click and applies the exceptions axe can't see (who set the
 *   size, equivalent controls), so its tier stands when both report the target (#207).
 * - axe-core's `avoid-inline-spacing` and engine-visual's `visual/text-spacing-inline-important`
 *   both report a style attribute that locks letter or word spacing with `!important` (1.4.12).
 *   engine-visual also measures line height and `normal` values, which axe can pass. axe's rule
 *   comes first so its finding id stays the same when both agree; the merged finding keeps the
 *   visual layer's measured values in `evidence.data`.
 * - engine-visual's `visual/symbol-contrast` and axe-core's `static/color-contrast` question
 *   ("Element content contains only non-text characters") are about the same symbol-only
 *   element, such as an arrow link. When the symbol reaches 3:1 the visual pass settles the
 *   question (ADR 0003); when it doesn't, the measured finding takes the question in, so the
 *   reader gets one finding with the measurement instead of a second, open question (#188).
 *   engine-visual comes first: a measured `needs-review` is kept over axe's `needs-review`.
 */
export const OVERLAPPING_RULES: readonly (readonly string[])[] = [
  ['static/label-content-name-mismatch', 'at/label-in-name', 'voice/no-match'],
  ['at/role-missing', 'voice/non-actionable-match', 'voice/hidden-from-numbers'],
  ['static/link-in-text-block', 'visual/link-color-only'],
  ['visual/target-size', 'static/target-size'],
  ['static/avoid-inline-spacing', 'visual/text-spacing-inline-important'],
  ['visual/symbol-contrast', 'static/color-contrast'],
];

/** engine-keyboard's keyboard parity rule (`state-parity.ts`). */
const STATE_PARITY_RULE = 'keyboard/pointer-only-state';

/**
 * Rules that can report the same 2.1.1 barrier on the same trigger as
 * `keyboard/pointer-only-state` (#193): a control only the mouse can use. Each is merged with the
 * parity finding pairwise (`mergeStateParityOverlaps`), never with each other, so findings these
 * rules already gave separately stay as they were. The existing rule comes first in each pair, so
 * its finding id stays the same when both agree on the tier.
 */
export const STATE_PARITY_OVERLAPS: readonly string[] = [
  'keyboard/click-not-focusable',
  'keyboard/hover-link-unreachable',
  'keyboard/hover-only-content',
  'widgets/custom-control-keyboard',
  'widgets/disclosure-keyboard',
  'widgets/menu-keyboard',
  'widgets/nav-menu-keyboard',
  'widgets/unmarked-widget-keyboard',
];

/**
 * Collapses a `keyboard/pointer-only-state` finding and a finding of one of
 * `STATE_PARITY_OVERLAPS` on the same page, state, viewport and selector into one, as
 * `mergeOverlappingRules` does for a group of two: the most severe tier wins, the other rule is
 * listed in `evidence.data.alsoReportedBy`, and the criteria are joined. When the other rule's
 * finding is kept (an equal tier keeps it), the parity check's own evidence goes with it whole in
 * `evidence.data.keyboardParity` (both paths, the Tab walk, `proven` and the page's "N of M"), so
 * its keys can't be overwritten by the other rule's fields of the same name.
 */
export function mergeStateParityOverlaps(findings: readonly Finding[]): Finding[] {
  const parity = findings.filter((f) => f.ruleId === STATE_PARITY_RULE);
  if (!parity.length) return [...findings];
  const merged = STATE_PARITY_OVERLAPS.reduce<Finding[]>(
    (acc, rule) => mergeOverlappingRules(acc, [[rule, STATE_PARITY_RULE]], []),
    [...findings],
  );
  const where = (f: Finding) =>
    JSON.stringify([f.page.url, f.page.state, f.page.viewport, f.target.selector]);
  const parityData = new Map(parity.map((f) => [where(f), f.evidence.data]));
  return merged.map((f) => {
    const also = f.evidence.data?.['alsoReportedBy'];
    if (f.ruleId === STATE_PARITY_RULE || !Array.isArray(also) || !also.includes(STATE_PARITY_RULE))
      return f;
    const data = parityData.get(where(f));
    return data
      ? { ...f, evidence: { ...f.evidence, data: { ...f.evidence.data, keyboardParity: data } } }
      : f;
  });
}

/**
 * Rules that settle their overlap group (ADR 0034): deterministic rules that measure the whole
 * requirement, exceptions included, on every element their peers check. When one reports an
 * element, its tier is the group's tier for it; when it recorded a verified pass for the element,
 * its peers' findings there are resolved by that pass.
 *
 * - `visual/target-size` measures the area that takes the click (`::before`/`::after` hit areas,
 *   labels of checkboxes and radios), finds equivalent controls and tells a size the author set
 *   from the browser's default. axe-core's `target-size` measures the element's box only.
 */
export const SETTLING_RULES: readonly string[] = ['visual/target-size'];

/**
 * Collapses findings from overlapping rules (see `OVERLAPPING_RULES`) on the same element into
 * one: the settling rule's finding when one is present (`SETTLING_RULES`), otherwise the
 * strongest: the most severe tier, then the highest confidence, then the group's order.
 * The kept finding takes the evidence fields it lacks from the others, the union of their WCAG
 * criteria, and lists the dropped rule ids in `evidence.data.alsoReportedBy`.
 */
export function mergeOverlappingRules(
  findings: readonly Finding[],
  groups: readonly (readonly string[])[] = OVERLAPPING_RULES,
  settling: readonly string[] = SETTLING_RULES,
): Finding[] {
  const groupOf = new Map<string, { group: number; rank: number }>();
  groups.forEach((rules, group) => rules.forEach((r, rank) => groupOf.set(r, { group, rank })));
  const key = (f: Finding, group: number) =>
    JSON.stringify([group, f.page.url, f.page.state, f.page.viewport, f.target.selector]);
  const buckets = new Map<string, Finding[]>();
  for (const f of findings) {
    const g = groupOf.get(f.ruleId);
    if (!g) continue;
    const k = key(f, g.group);
    buckets.set(k, [...(buckets.get(k) ?? []), f]);
  }
  const rank = (f: Finding) => groupOf.get(f.ruleId)?.rank ?? 0;
  const replaced = new Map<Finding, Finding | null>();
  for (const bucket of buckets.values()) {
    if (new Set(bucket.map((f) => f.ruleId)).size < 2) continue;
    const settles = (f: Finding) => (settling.includes(f.ruleId) && !isAiEngine(f.engine) ? 0 : 1);
    const [best, ...rest] = [...bucket].sort(
      (a, b) =>
        settles(a) - settles(b) ||
        compareTiers(a.tier, b.tier) ||
        b.confidence - a.confidence ||
        rank(a) - rank(b),
    ) as [Finding, ...Finding[]];
    const others = rest.filter((f) => f.ruleId !== best.ruleId);
    const evidence = { ...best.evidence };
    for (const o of others) {
      for (const [k, v] of Object.entries(o.evidence) as [keyof Finding['evidence'], unknown][]) {
        if (k !== 'data' && evidence[k] === undefined) Object.assign(evidence, { [k]: v });
      }
    }
    const data = Object.assign({}, ...others.map((o) => o.evidence.data), best.evidence.data, {
      alsoReportedBy: [...new Set(others.map((o) => o.ruleId))],
    }) as Record<string, unknown>;
    const merged: Finding = {
      ...best,
      wcag: [...new Set([...best.wcag, ...others.flatMap((o) => o.wcag)])],
      evidence: { ...evidence, data },
    };
    for (const f of bucket) replaced.set(f, f === best ? merged : null);
  }
  if (!replaced.size) return [...findings];
  return findings.flatMap((f) => {
    const r = replaced.get(f);
    return r === undefined ? [f] : r === null ? [] : [r];
  });
}

/**
 * Resolves findings of an overlap group on an element that the group's settling rule measured
 * and found compliant (ADR 0034): a verified pass recorded by that rule, by a deterministic
 * engine, on the same selector, page URL, state and viewport. Every tier is resolved, because the
 * settling rule measured what the peer can't (the area that takes the click, an exception), and
 * each resolved finding is returned with the pass that settled it, so the decision is auditable.
 * Run it after `mergeOverlappingRules` and before `resolveWithPasses`.
 */
export function settleOverlapsWithPasses(
  findings: readonly Finding[],
  passes: readonly PassRecord[],
  groups: readonly (readonly string[])[] = OVERLAPPING_RULES,
  settling: readonly string[] = SETTLING_RULES,
): { findings: Finding[]; resolved: ResolvedFinding[] } {
  const settledBy = new Map<string, string[]>();
  for (const group of groups) {
    const rules = group.filter((r) => settling.includes(r));
    if (!rules.length) continue;
    for (const r of group) if (!rules.includes(r)) settledBy.set(r, rules);
  }
  const usable = passes.filter((p) => settling.includes(p.ruleId) && !isAiEngine(p.engine));
  if (!settledBy.size || !usable.length) return { findings: [...findings], resolved: [] };
  const kept: Finding[] = [];
  const resolved: ResolvedFinding[] = [];
  for (const finding of findings) {
    const rules = settledBy.get(finding.ruleId);
    const pass = rules
      ? usable.find(
          (p) =>
            rules.includes(p.ruleId) &&
            p.engine !== finding.engine &&
            p.selector === finding.target.selector &&
            p.page.url === finding.page.url &&
            p.page.state === finding.page.state &&
            p.page.viewport === finding.page.viewport,
        )
      : undefined;
    if (pass) resolved.push({ finding, resolvedBy: pass });
    else kept.push(finding);
  }
  return { findings: kept, resolved };
}

/** Rule whose default-size questions are asked once per page view (`groupDefaultSizeTargets`). */
const TARGET_SIZE_RULE = 'visual/target-size';
/** Most targets listed in a grouped default-size question's `evidence.data.targets`. */
export const DEFAULT_SIZE_TARGETS_LISTED = 20;
/** Most target selectors named in a grouped finding's message. */
const DEFAULT_SIZE_TARGETS_NAMED = 5;

const isDefaultSizeQuestion = (f: Finding): boolean =>
  f.ruleId === TARGET_SIZE_RULE &&
  f.tier === 'needs-review' &&
  !isAiEngine(f.engine) &&
  f.evidence.data?.['reason'] === 'default-size';

/** The fields of a default-size finding kept in the grouped finding's list of targets. */
function listedTarget(f: Finding): Record<string, unknown> {
  const data = f.evidence.data ?? {};
  const keep = ['width', 'height', 'neighbor', 'viewportWidth', 'viewportHeight'] as const;
  const out: Record<string, unknown> = { selector: f.target.selector };
  if (f.target.name) out['name'] = f.target.name;
  for (const k of keep) if (data[k] !== undefined) out[k] = data[k];
  return out;
}

/**
 * One question per page view for plain links and buttons at the browser's default size (#207):
 * `visual/target-size` `needs-review` findings whose `evidence.data.reason` is `default-size`, on
 * the same page URL, state and viewport, become one finding. A page of default-size links (a
 * GOV.UK page had 26) has one cause, the browser's default text size, and one answer: whether
 * the page made them small or crowded some other way. The first finding (in the order given) is
 * kept, with its id, selector, screenshot and markup. Its message and question count the targets,
 * `evidence.data.targetCount` gives the total, and `evidence.data.targets` lists the first
 * `DEFAULT_SIZE_TARGETS_LISTED` (selector, size, neighbor). Author-sized `violation`s and the
 * equivalent-control questions stay one per target.
 *
 * Run it after `mergeOverlappingRules`, `settleOverlapsWithPasses` and `resolveWithPasses`: they
 * match axe's `static/target-size` findings and the passes by selector, so grouping first would
 * leave axe's findings on the other targets unsettled. Pure.
 */
export function groupDefaultSizeTargets(
  findings: readonly Finding[],
  max: number = DEFAULT_SIZE_TARGETS_LISTED,
): Finding[] {
  const groups = new Map<string, Finding[]>();
  for (const f of findings) {
    if (!isDefaultSizeQuestion(f)) continue;
    const k = JSON.stringify([f.page.url, f.page.state, f.page.viewport]);
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const replaced = new Map<Finding, Finding | null>();
  for (const members of groups.values()) {
    // One entry per selector: the phone-width pass can report a target the full width also did.
    const bySelector = new Map<string, Finding>();
    for (const f of members)
      if (!bySelector.has(f.target.selector)) bySelector.set(f.target.selector, f);
    const [rep] = members;
    if (!rep || bySelector.size < 2) continue;
    const unique = [...bySelector.values()];
    const total = unique.length;
    const named = unique.slice(0, DEFAULT_SIZE_TARGETS_NAMED).map((f) => f.target.selector);
    const more = total - named.length;
    const list = `${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    const alsoReportedBy = [
      ...new Set(
        members.flatMap((f) => {
          const also = f.evidence.data?.['alsoReportedBy'];
          return Array.isArray(also) ? also.filter((r): r is string => typeof r === 'string') : [];
        }),
      ),
    ];
    const merged: Finding = {
      ...rep,
      wcag: [...new Set(members.flatMap((f) => f.wcag))],
      confidence: Math.max(...members.map((f) => f.confidence)),
      message: `${total} plain links or buttons on this page are smaller than 24 x 24 CSS px, and a 24px circle centered on each touches another target: ${list}. People with limited dexterity may activate the wrong one. Their size is the browser's default for their text and the page's CSS doesn't change it, so whether the user-agent exception applies needs a person.`,
      question: `${total} plain links or buttons on this page (listed in the evidence) are drawn at the browser's default size for their text, and the page's CSS doesn't change that size. Did the page make them this small or this crowded some other way (its font, or packing targets together outside a sentence), so the user-agent exception of 2.5.8 doesn't apply?`,
      evidence: {
        ...rep.evidence,
        data: {
          ...rep.evidence.data,
          targetCount: total,
          targets: unique.slice(0, Math.max(0, max)).map(listedTarget),
          ...(alsoReportedBy.length ? { alsoReportedBy } : {}),
        },
      },
    };
    for (const f of members) replaced.set(f, f === rep ? merged : null);
  }
  if (!replaced.size) return [...findings];
  return findings.flatMap((f) => {
    const r = replaced.get(f);
    return r === undefined ? [f] : r === null ? [] : [r];
  });
}

/**
 * Drops findings from replayed states that the default state of the same page and viewport already
 * reported for the same rule and selector: a barrier visible in every state is one issue, not one
 * per state. Dedupe is by `ruleId + selector`, not by id, because the id includes the state.
 * Findings of the dark colour-scheme pass (`color-scheme:dark`, #504) are left alone: the same
 * element can fail differently in each scheme, so `dropSchemeDuplicates` compares them with their
 * light finding by message instead.
 */
export function dropStateDuplicates(findings: readonly Finding[]): Finding[] {
  const key = (f: Finding) =>
    JSON.stringify([f.page.url, f.page.viewport, f.ruleId, f.target.selector]);
  const inDefault = new Set(findings.filter((f) => f.page.state === 'default').map(key));
  return findings.filter(
    (f) => f.page.state === 'default' || isColorSchemeState(f.page.state) || !inDefault.has(key(f)),
  );
}
