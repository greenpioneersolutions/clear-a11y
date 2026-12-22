import {
  applyTierPolicy,
  compareTiers,
  isAiEngine,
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

/**
 * Drops findings from replayed states that the default state of the same page and viewport already
 * reported for the same rule and selector: a barrier visible in every state is one issue, not one
 * per state. Dedupe is by `ruleId + selector`, not by id, because the id includes the state.
 */
export function dropStateDuplicates(findings: readonly Finding[]): Finding[] {
  const key = (f: Finding) =>
    JSON.stringify([f.page.url, f.page.viewport, f.ruleId, f.target.selector]);
  const inDefault = new Set(findings.filter((f) => f.page.state === 'default').map(key));
  return findings.filter((f) => f.page.state === 'default' || !inDefault.has(key(f)));
}
