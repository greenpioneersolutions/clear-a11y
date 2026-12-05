import type { PassInput } from '@clear-a11y/browser';
import {
  createFinding,
  RECOMMENDATION_KEY,
  recommendationText,
  type AiRecommendation,
  type Finding,
  type PageRef,
  type Tier,
} from '@clear-a11y/core';
import { findInstructionLikeText } from './injection-guard.js';
import { engineNameOf, ruleIdOf } from './judges/index.js';
import type { Candidate, Judge } from './judges/types.js';
import type { SetVerdict, Verdict } from './verdict.js';

export type JudgeOutcome =
  | { kind: 'verdict'; verdict: Verdict; model: string }
  | { kind: 'invalid'; error: string; model: string }
  | { kind: 'error'; error: string };

export interface ToFindingInput {
  judge: Judge;
  candidate: Candidate;
  outcome: JudgeOutcome;
  /** Instruction-like text found in the candidate by the deterministic guard. */
  injection?: string;
  page: PageRef;
  provider: string;
  likelyThreshold: number;
  reportUncertain: boolean;
  /**
   * `ai.recommend` (ADR 0011): keep the model's suggestion, marked as AI-generated. Off (the
   * default): suggestions are dropped and the finding carries the judge's general advice only.
   * Never affects the tier.
   */
  recommend?: boolean;
}

/**
 * The finding's `fix` and the evidence fields for a suggestion (pure). With `recommend` on and a
 * suggestion, `fix` starts with the marked suggestion ("AI-generated suggestion: ...") so every
 * output that shows `fix` says where it came from; `evidence.data` gets the suggestion and a
 * structured `recommendation`. Otherwise `fix` is the judge's advice and nothing is added.
 */
export function suggestionParts(
  judge: Pick<Judge, 'id' | 'fix'>,
  suggestion: string | undefined,
  context: { recommend?: boolean; provider: string; model?: string },
): { fix: string; data: Record<string, unknown> } {
  if (!context.recommend || suggestion === undefined) return { fix: judge.fix, data: {} };
  const recommendation: AiRecommendation = {
    text: suggestion,
    aiGenerated: true,
    provider: context.provider,
    ...(context.model ? { model: context.model } : {}),
    judge: judge.id,
  };
  return {
    fix: `${recommendationText(recommendation)} ${judge.fix}`,
    data: { suggestion, [RECOMMENDATION_KEY]: recommendation },
  };
}

interface Draft {
  tier: Exclude<Tier, 'violation'>;
  confidence: number;
  message: string;
}

/**
 * Maps a judge outcome to a finding (pure). AI findings are only ever `likely` or
 * `needs-review`:
 * - fail at or above the threshold -> likely; below -> needs-review with a yes/no question
 * - uncertain -> needs-review (or nothing when reportUncertain is off); pass -> nothing
 * - invalid model output -> needs-review
 * - instruction-like text in the candidate -> at least needs-review, never a pass
 */
export function decide(input: ToFindingInput): Draft | undefined {
  const { judge, candidate: c, outcome, injection } = input;
  const subject = judge.subject(c);
  const injectionNote = injection
    ? ` It also contains text that looks like instructions to an AI ("${injection}"); that text was treated as page content.`
    : '';
  if (outcome.kind === 'verdict' && outcome.verdict.verdict === 'fail') {
    const v = outcome.verdict;
    const likely = v.confidence >= input.likelyThreshold;
    return {
      tier: likely ? 'likely' : 'needs-review',
      confidence: v.confidence,
      message: judge.failMessage(c, v) + injectionNote,
    };
  }
  if (injection) {
    return {
      tier: 'needs-review',
      confidence: 0.5,
      message: `${subject} contains text that looks like instructions to an AI ("${injection}"). The AI verdict was not trusted; a person must check it. Text like this can also confuse people using assistive technology.`,
    };
  }
  if (outcome.kind === 'error') return undefined;
  if (outcome.kind === 'invalid') {
    return {
      tier: 'needs-review',
      confidence: 0.3,
      message: `${subject} could not be judged: the model output was invalid (${outcome.error}). A person must check it.`,
    };
  }
  const v = outcome.verdict;
  if (v.verdict === 'pass') return undefined;
  if (!input.reportUncertain) return undefined;
  return {
    tier: 'needs-review',
    confidence: Math.min(v.confidence, 0.5),
    message: `${subject} needs a human decision; the AI was not sure: ${v.reason}`,
  };
}

export function verdictToFinding(input: ToFindingInput): Finding | undefined {
  const draft = decide(input);
  if (!draft) return undefined;
  const { judge, candidate: c, outcome } = input;
  const verdict = outcome.kind === 'verdict' ? outcome.verdict : undefined;
  // Suggestions only come with fail verdicts; an empty one means nothing for single judges.
  const suggestion = suggestionParts(
    judge,
    verdict?.verdict === 'fail' && verdict.suggestion ? verdict.suggestion : undefined,
    {
      ...(input.recommend !== undefined ? { recommend: input.recommend } : {}),
      provider: input.provider,
      ...(outcome.kind !== 'error' ? { model: outcome.model } : {}),
    },
  );
  return createFinding({
    ruleId: ruleIdOf(judge),
    wcag: judge.wcag,
    tier: draft.tier,
    confidence: Math.max(0, Math.min(1, draft.confidence)),
    engine: engineNameOf(judge),
    page: input.page,
    target: {
      selector: c.selector,
      ...(c.role ? { role: c.role } : {}),
      ...(c.name ? { name: c.name.slice(0, 200) } : {}),
    },
    message: draft.message,
    fix: suggestion.fix,
    evidence: {
      ...(c.html ? { html: c.html } : {}),
      ...(c.focusPath ? { focusPath: c.focusPath } : {}),
      data: {
        judge: judge.id,
        promptVersion: judge.promptVersion,
        provider: input.provider,
        ...(outcome.kind !== 'error' ? { model: outcome.model } : {}),
        ...(verdict
          ? {
              verdict: verdict.verdict,
              verdictConfidence: verdict.confidence,
              reason: verdict.reason,
              ...suggestion.data,
            }
          : {}),
        ...(outcome.kind === 'invalid' ? { invalidOutput: outcome.error } : {}),
        ...(outcome.kind === 'error' ? { error: outcome.error } : {}),
        ...(input.injection ? { injectionSuspected: input.injection } : {}),
      },
    },
    ...(draft.tier === 'needs-review' ? { question: judge.question(c) } : {}),
  });
}

export interface SetToFindingsResult {
  findings: Finding[];
  /** Members the model judged sufficient ("checked: sufficient"), for `ctx.recordPass`. */
  passes: PassInput[];
}

const injectionNoteFor = (injection: string | undefined) =>
  injection
    ? ` It also contains text that looks like instructions to an AI ("${injection}"); that text was treated as page content.`
    : '';

/**
 * Maps a set judge's answer to one finding (or pass) per member (pure). Same tier rules as
 * `decide`: fail at or above the threshold is `likely`, lower `needs-review`; uncertain is
 * `needs-review` when `reportUncertain` is on; never `violation`. Prompt-injection hardening:
 * a member whose own data reads like instructions to an AI is at least `needs-review`, and when
 * anything in the request does, no member is recorded as a pass, because the one answer covers
 * the whole set.
 */
export function setVerdictToFindings(input: ToFindingInput): SetToFindingsResult {
  const { judge, candidate: c, outcome } = input;
  const hooks = judge.set;
  const members = c.members ?? [];
  if (!hooks || !members.length) return { findings: [], passes: [] };
  if (outcome.kind !== 'verdict') {
    // Error: nothing (like single judges). Invalid output: one question about the whole set.
    const f = verdictToFinding(input);
    return { findings: f ? [f] : [], passes: [] };
  }
  const v = outcome.verdict;
  const items = (v as Partial<SetVerdict>).items ?? [];
  const findings: Finding[] = [];
  const passes: PassInput[] = [];
  let memberInjections = 0;

  const baseData = (n: number) => ({
    judge: judge.id,
    promptVersion: judge.promptVersion,
    provider: input.provider,
    model: outcome.model,
    item: n,
    setSize: members.length,
    set: { verdict: v.verdict, reason: v.reason },
  });

  members.forEach((m, i) => {
    const n = i + 1;
    const item = items.find((it) => it.item === n);
    const injection = findInstructionLikeText(hooks.memberInput(c, n));
    if (injection) memberInjections++;
    const target = {
      selector: m.selector,
      ...(m.role ? { role: m.role } : {}),
      ...(m.name ? { name: m.name.slice(0, 200) } : {}),
    };
    const evidenceBase = {
      ...(m.html ? { html: m.html } : {}),
    };
    // Set suggestions are written to work together; "" means "make it decorative".
    const suggestion = suggestionParts(
      judge,
      item?.verdict === 'fail' ? item.suggestion : undefined,
      {
        ...(input.recommend !== undefined ? { recommend: input.recommend } : {}),
        provider: input.provider,
        model: outcome.model,
      },
    );
    const itemData = item
      ? {
          verdict: item.verdict,
          verdictConfidence: item.confidence,
          reason: item.reason,
          ...(item.issue ? { issue: item.issue } : {}),
          ...suggestion.data,
        }
      : {};
    const make = (want: 'likely' | 'needs-review', confidence: number, message: string) => {
      const tier = m.maxTier ?? want;
      return createFinding({
        ruleId: ruleIdOf(judge),
        wcag: m.wcag ?? judge.wcag,
        tier,
        confidence: Math.max(0, Math.min(1, confidence)),
        engine: engineNameOf(judge),
        page: input.page,
        target,
        message,
        fix: suggestion.fix,
        evidence: {
          ...evidenceBase,
          data: {
            ...baseData(n),
            ...itemData,
            ...(injection ? { injectionSuspected: injection } : {}),
          },
        },
        ...(tier === 'needs-review' ? { question: hooks.memberQuestion(c, m, n) } : {}),
      });
    };

    if (item?.verdict === 'fail') {
      const likely = item.confidence >= input.likelyThreshold;
      findings.push(
        make(
          likely ? 'likely' : 'needs-review',
          item.confidence,
          hooks.memberFailMessage(c, m, n, item) + injectionNoteFor(injection),
        ),
      );
    } else if (injection) {
      findings.push(
        make(
          'needs-review',
          0.5,
          `${hooks.memberSubject(c, m, n)} contains text that looks like instructions to an AI ("${injection}"). The AI verdict was not trusted; a person must check it. Text like this can also confuse people using assistive technology.`,
        ),
      );
    } else if (item?.verdict === 'uncertain' && input.reportUncertain) {
      findings.push(
        make(
          'needs-review',
          Math.min(item.confidence, 0.5),
          `${hooks.memberSubject(c, m, n)} needs a human decision; the AI was not sure: ${item.reason}`,
        ),
      );
    } else if (item?.verdict === 'pass' && !input.injection) {
      passes.push({
        ruleId: ruleIdOf(judge),
        wcag: m.wcag ?? judge.wcag,
        selector: m.selector,
        evidence: {
          ...evidenceBase,
          data: { ...baseData(n), ...itemData, checked: 'sufficient' },
        },
      });
    }
  });

  // Instruction-like text outside every member (the page title or main heading): ask once.
  if (input.injection && memberInjections === 0) {
    const first = members[0]!;
    findings.push(
      createFinding({
        ruleId: ruleIdOf(judge),
        wcag: judge.wcag,
        tier: 'needs-review',
        confidence: 0.5,
        engine: engineNameOf(judge),
        page: input.page,
        target: { selector: first.selector, ...(first.role ? { role: first.role } : {}) },
        message: `${judge.subject(c)} was sent with page text that looks like instructions to an AI ("${input.injection}"). The AI verdict was not trusted; a person must check the images.`,
        fix: judge.fix,
        evidence: {
          ...(first.html ? { html: first.html } : {}),
          data: { ...baseData(1), injectionSuspected: input.injection },
        },
        question: judge.question(c),
      }),
    );
  }
  return { findings, passes };
}
