import { randomBytes } from 'node:crypto';
import { captureElement, type Engine, type PageContext } from '@clear-a11y/browser';
import type { ClearA11yConfig, Finding, IncompletePageReason, OptInFamily } from '@clear-a11y/core';
import { isNativeJudgeId, parseAiOptions, type AiOptions, type JudgeId } from './config.js';
import { buildPrompt } from './delimit.js';
import { AiConfigError, AiProviderError } from './errors.js';
import { findInstructionLikeText } from './injection-guard.js';
import { JUDGES, judgeById, ruleIdOf } from './judges/index.js';
import type { Candidate, Judge } from './judges/types.js';
import { loadPrompt } from './prompts.js';
import type { AiProvider, CompletionRequest } from './providers/types.js';
import { recordingKey } from './recording-key.js';
import { setVerdictToFindings, verdictToFinding, type JudgeOutcome } from './to-finding.js';
import {
  parseSetVerdict,
  parseVerdict,
  SET_VERDICT_JSON_SCHEMA,
  SET_VERDICT_JSON_SCHEMA_NO_SUGGESTION,
  VERDICT_JSON_SCHEMA,
  VERDICT_JSON_SCHEMA_NO_SUGGESTION,
} from './verdict.js';

export const ENGINE_NAME = 'ai-judges';

/** Version of the shared system prompt (prompts/system.v<N>.md). */
export const SYSTEM_PROMPT_VERSION = 1;

/** Screenshot crops per page for likely findings. */
const MAX_SCREENSHOTS = 5;

export interface AiEngineOptions {
  /**
   * Judges to run (ids or custom judges). Defaults to the web judges named in `ai.judges`, or
   * every built-in web judge when `ai.judges` is empty. Native-only ids (`NATIVE_JUDGE_IDS`) are
   * skipped here too.
   */
  judges?: readonly (JudgeId | Judge)[];
  /** Nonce for the data-block delimiter. Defaults to a random value per request. */
  nonce?: () => string;
}

export interface AiEngine extends Engine {
  /** Model requests made so far by this engine instance (the per-scan cap counts these). */
  calls(): number;
  /**
   * `['ai']` once a candidate went unjudged (a failed request, the candidate cap dropped it, a
   * call cap or the time budget left it unsent, candidate selection threw, or the engine disabled
   * itself), else `[]`.
   * Cumulative for the instance. An invalid model answer is not a gap (ADR 0026).
   */
  incompleteFamilies(): readonly OptInFamily[];
}

export interface PreparedRequest {
  judge: Judge;
  candidate: Candidate;
  injection?: string;
  request: CompletionRequest;
}

/** Builds the model request for one candidate. Page data only ever goes inside the data block. */
export function prepareRequest(
  judge: Judge,
  candidate: Candidate,
  options: Pick<AiOptions, 'maxTokens'> & Partial<Pick<AiOptions, 'recommend'>>,
  nonce: string,
): PreparedRequest {
  const system = loadPrompt('system', SYSTEM_PROMPT_VERSION).body;
  const template = loadPrompt(judge.id, judge.promptVersion).body;
  const injection = findInstructionLikeText(candidate.input);
  const images = candidate.images ?? (candidate.image ? [candidate.image] : []);
  return {
    judge,
    candidate,
    ...(injection ? { injection } : {}),
    request: {
      system,
      prompt: buildPrompt(template, candidate.input, nonce),
      ...(images.length ? { images } : {}),
      maxTokens: options.maxTokens,
      // Set judges answer per member: one item per element of the set. Without `ai.recommend`
      // the schema has no suggestion field, so the model writes none (ADR 0020).
      jsonSchema: options.recommend
        ? judge.set
          ? SET_VERDICT_JSON_SCHEMA
          : VERDICT_JSON_SCHEMA
        : judge.set
          ? SET_VERDICT_JSON_SCHEMA_NO_SUGGESTION
          : VERDICT_JSON_SCHEMA_NO_SUGGESTION,
      meta: {
        judge: judge.id,
        promptVersion: judge.promptVersion,
        key: recordingKey(judge.id, candidate.input),
        input: candidate.input,
      },
    },
  };
}

const randomNonce = () => randomBytes(9).toString('hex');

/**
 * The web judges for a list of ids or custom judges, in order. Ids of judges that never run on
 * web pages (`NATIVE_JUDGE_IDS`, used by createNativeAiEngine) are skipped, so a list that names
 * only native judges runs no web judges instead of failing with "unknown judge".
 */
const webJudgesFor = (judges: readonly (JudgeId | Judge)[]): Judge[] =>
  judges.flatMap((j) => (typeof j !== 'string' ? [j] : isNativeJudgeId(j) ? [] : [judgeById(j)]));

async function pool<T>(items: readonly T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

/**
 * The AI judges as one engine. Deterministic code selects candidates (capped per judge and per
 * page), each candidate becomes one schema-constrained question to the configured model, and
 * the answer maps to a `likely` or `needs-review` finding whose engine is `ai-<judge>`.
 * Nothing runs, and nothing is sent, when the provider is `none`.
 *
 * Gaps are also reported per page view through `ctx.reportIncomplete` (ADR 0026): `cap` with the
 * judge's rule id when `maxCandidatesPerJudge` dropped candidates, `time-budget` when the page's
 * time budget left a candidate unsent, and `incomplete` for any other gap (a failed request,
 * selection throwing, the call cap, the engine disabled), with the judge's rule id when the gap
 * belongs to one judge.
 */
export function createAiEngine(
  config: Pick<ClearA11yConfig, 'ai'>,
  provider: AiProvider,
  engineOptions: AiEngineOptions = {},
): AiEngine {
  const options = parseAiOptions(config.ai);
  const judges: Judge[] = engineOptions.judges
    ? webJudgesFor(engineOptions.judges)
    : options.judges.length
      ? webJudgesFor(options.judges)
      : [...JUDGES];
  const nonce = engineOptions.nonce ?? randomNonce;
  let calls = 0;
  let disabledReason: string | undefined;
  // Set once any candidate this engine should have judged went unjudged (ADR 0026).
  let incomplete = false;

  return {
    name: ENGINE_NAME,
    mutatesPage: false,
    // aria-communication reviews what engine-at's announcement recorder heard (ADR 0018).
    readsObservations: true,
    calls: () => calls,
    incompleteFamilies: () => (incomplete ? ['ai'] : []),
    async run(ctx: PageContext): Promise<Finding[]> {
      // The `none` provider: the run has no AI family at all, so nothing is incomplete.
      if (!provider.available) return [];
      const report = (reason: IncompletePageReason, judge?: Judge) =>
        ctx.reportIncomplete?.(reason, judge ? { ruleId: ruleIdOf(judge) } : undefined);
      if (disabledReason) {
        ctx.log.debug('ai judges disabled for this scan', { reason: disabledReason });
        incomplete = true;
        report('incomplete');
        return [];
      }
      const started = Date.now();
      const budgetMs = options.budgetMs ?? Math.max(5_000, Math.floor(ctx.config.timeoutMs * 0.8));
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), budgetMs);
      try {
        // 1. Deterministic candidate selection (sequential: it reads the live page).
        const prepared: PreparedRequest[] = [];
        for (const judge of judges.filter((j) => j.runsIn(ctx))) {
          const limit = options.maxCandidatesPerJudge;
          let candidates: Candidate[] = [];
          let capped = false;
          try {
            candidates = await judge.select(ctx, {
              limit,
              images: options.images && provider.supportsImages !== false,
              capped: () => {
                capped = true;
              },
            });
          } catch (err) {
            ctx.log.warn(`ai ${judge.id}: candidate selection failed`, { error: String(err) });
            incomplete = true;
            report('incomplete', judge);
          }
          // A custom judge that ignores `limit` is cut here, so no more than the cap is ever sent.
          if (candidates.length > limit) {
            candidates = candidates.slice(0, limit);
            capped = true;
          }
          if (capped) {
            // Candidates the judge would have sent stay unjudged on this page (ADR 0026).
            incomplete = true;
            report('cap', judge);
          }
          for (const c of candidates) prepared.push(prepareRequest(judge, c, options, nonce()));
        }
        const pageCap = Math.min(options.maxCallsPerPage, options.maxCallsPerScan - calls);
        const toSend = prepared.slice(0, Math.max(0, pageCap));
        if (prepared.length > toSend.length) {
          incomplete = true;
          // The call cap is per page and per scan, not per judge.
          report('incomplete');
          ctx.log.info('ai judges: candidate cap reached', {
            candidates: prepared.length,
            sent: toSend.length,
          });
        }
        calls += toSend.length;
        // Over the cap: guard-flagged candidates still get their deterministic finding.
        const outcomes = new Map<PreparedRequest, JudgeOutcome>();
        for (const p of prepared.slice(toSend.length)) {
          outcomes.set(p, { kind: 'error', error: 'not sent: call cap reached' });
        }

        // 2. Model requests (no page access), a few in flight at a time.
        let warned = false;
        await pool(toSend, options.concurrency, async (p) => {
          if (deadline.signal.aborted || disabledReason) {
            const budget = deadline.signal.aborted;
            outcomes.set(p, {
              kind: 'error',
              error: budget ? 'not sent: time budget used' : 'not sent: AI judges disabled',
            });
            incomplete = true;
            report(budget ? 'time-budget' : 'incomplete', p.judge);
            return;
          }
          try {
            const res = await provider.complete({ ...p.request, signal: deadline.signal });
            const parsed = p.judge.set ? parseSetVerdict(res.text) : parseVerdict(res.text);
            outcomes.set(
              p,
              parsed.ok
                ? { kind: 'verdict', verdict: parsed.verdict, model: res.model }
                : { kind: 'invalid', error: parsed.error, model: res.model },
            );
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            outcomes.set(p, { kind: 'error', error: message });
            incomplete = true;
            report(deadline.signal.aborted ? 'time-budget' : 'incomplete', p.judge);
            if (err instanceof AiConfigError || (err instanceof AiProviderError && err.fatal)) {
              disabledReason = message;
            }
            if (!warned) {
              warned = true;
              ctx.log.warn(`ai ${p.judge.id}: model request failed`, { error: message });
            }
          }
        });

        // 3. Map outcomes to findings.
        const page = { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name };
        const findings: Finding[] = [];
        for (const p of prepared) {
          const input = {
            judge: p.judge,
            candidate: p.candidate,
            outcome: outcomes.get(p) ?? { kind: 'error' as const, error: 'no outcome' },
            ...(p.injection ? { injection: p.injection } : {}),
            page,
            provider: provider.name,
            likelyThreshold: options.likelyThreshold,
            reportUncertain: options.reportUncertain,
            recommend: options.recommend,
          };
          if (p.judge.set) {
            // One answer for several elements: a finding per member, a pass for the rest.
            const set = setVerdictToFindings(input);
            findings.push(...set.findings);
            for (const pass of set.passes) ctx.recordPass?.(pass);
            continue;
          }
          const f = verdictToFinding(input);
          if (f) findings.push(f);
        }
        let shots = 0;
        for (const f of findings) {
          if (f.tier !== 'likely' || shots >= MAX_SCREENSHOTS) continue;
          const shot = await captureElement(ctx, f.target.selector, f.ruleId.replace('/', '-'));
          if (shot) {
            f.evidence.screenshot = shot;
            shots++;
          }
        }
        ctx.log.debug('ai judges done', {
          url: ctx.url,
          state: ctx.state,
          sent: toSend.length,
          findings: findings.length,
          ms: Date.now() - started,
        });
        return findings;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
