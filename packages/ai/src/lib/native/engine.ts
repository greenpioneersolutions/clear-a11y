import { randomBytes } from 'node:crypto';
import type {
  ClearA11yConfig,
  Finding,
  IncompletePageReason,
  OptInFamily,
  RuleMeta,
} from '@clear-a11y/core';
import type { NativeEngine, NativeNode, ScreenContext } from '@clear-a11y/device';
import { parseAiOptions } from '../config.js';
import { prepareRequest, type PreparedRequest } from '../engine.js';
import { AiConfigError, AiProviderError } from '../errors.js';
import { engineNameOf, ruleIdOf } from '../judges/index.js';
import { quote, type Candidate, type Judge } from '../judges/types.js';
import type { AiProvider } from '../providers/types.js';
import { verdictToFinding, type JudgeOutcome } from '../to-finding.js';
import { parseVerdict } from '../verdict.js';
import {
  selectNativeLabelCandidates,
  snapshotCropper,
  type NativeLabelCandidate,
} from './candidates.js';

/** Screenshot crops saved as evidence per screen, for likely findings. */
const MAX_SCREENSHOTS = 5;

/** Spoken role names for messages ("This text field"). */
const ROLE_WORDS: Readonly<Record<string, string>> = {
  textfield: 'text field',
  menuitem: 'menu item',
  progressbar: 'progress bar',
  scrollview: 'scroll view',
  cell: 'list item',
  header: 'heading',
  none: 'control',
  text: 'control',
  window: 'control',
};

const roleWord = (role: string | undefined): string =>
  role ? (ROLE_WORDS[role] ?? role) : 'control';

const labelOf = (c: Candidate): string => quote(c.input['label']);

/**
 * The native label judge. Its candidates come from native screen captures
 * (`selectNativeLabelCandidates`), never from a web page, so it is not one of the web judges in
 * `JUDGES`: `runsIn` is always false and `select` finds nothing on a page.
 */
export const nativeLabelJudge: Judge = {
  id: 'native-label-quality',
  wcag: ['2.4.6', '1.1.1'],
  title: 'Native label may not say what the control does',
  promptVersion: 1,
  fix: 'Give the control an accessibility label that names its action and, when several controls look alike, the item it acts on ("Add Blue T-shirt to cart", not "Button" or "More"). Give an image a label that says what it shows or is for. React Native: accessibilityLabel; Android: contentDescription; iOS: accessibilityLabel.',
  runsIn: () => false,
  select: async () => [],
  subject: (c) => `This ${roleWord(c.role)}`,
  failMessage: (c, v) =>
    c.role === 'image'
      ? `The label ${labelOf(c)} does not clearly say what this image shows: ${v.reason} Screen reader users hear only the label.`
      : `The label ${labelOf(c)} does not clearly say what this ${roleWord(c.role)} does: ${v.reason} Screen reader users hear only the label and the role, so they can't tell what it will do.`,
  question: (c) =>
    c.role === 'image'
      ? `Does the label ${labelOf(c)} tell a screen reader user what this image shows or is for?`
      : `Does the label ${labelOf(c)} tell a screen reader user what this ${roleWord(c.role)} does?`,
};

/** `ai-native-label-quality`. */
export const NATIVE_AI_ENGINE_NAME = engineNameOf(nativeLabelJudge);

/** Rule metadata of the native AI judges (`ai/native-*`). AI findings are never violations. */
export const nativeAiRules: RuleMeta[] = [
  {
    id: ruleIdOf(nativeLabelJudge),
    engine: NATIVE_AI_ENGINE_NAME,
    wcag: [...nativeLabelJudge.wcag],
    tier: 'likely',
    title: nativeLabelJudge.title,
    description: `AI judge for WCAG ${nativeLabelJudge.wcag.join(', ')} on native app screens. Deterministic code picks the labeled controls and images a screen reader stops on; a model you configure answers, for each, whether its label says what the control does or what the image shows. Findings are likely or needs-review, never violation.`,
    fix: nativeLabelJudge.fix,
  },
];

/**
 * Success criteria of one candidate: images 1.1.1; controls 2.4.6, plus 1.1.1 when they draw no
 * text (the label is then the text alternative of an icon).
 */
export function nativeLabelWcag(c: Pick<NativeLabelCandidate, 'node' | 'input'>): string[] {
  if (c.node.role === 'image') return ['1.1.1'];
  return c.input.visibleText ? ['2.4.6'] : ['2.4.6', '1.1.1'];
}

/** One line describing a node for `evidence.axTree`. Values are app content: data only. */
export function describeNativeNode(node: NativeNode): string {
  const b = node.bounds;
  const parts = [node.type, `role=${node.role}`];
  if (node.label) parts.push(`label=${JSON.stringify(node.label)}`);
  if (node.text && node.text !== node.label) parts.push(`text=${JSON.stringify(node.text)}`);
  if (node.id) parts.push(`id=${node.id}`);
  parts.push(
    `bounds=${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.width)}x${Math.round(b.height)}`,
  );
  return parts.join(' ');
}

/** The judge's view of a native candidate. The crop is only attached when it may be sent. */
function toCandidate(c: NativeLabelCandidate, sendImage: boolean): Candidate {
  return {
    selector: c.selector,
    role: c.node.role,
    ...(c.node.label ? { name: c.node.label } : {}),
    input: { ...c.input },
    ...(sendImage && c.crop
      ? { image: { mediaType: 'image/png', data: Buffer.from(c.crop).toString('base64') } }
      : {}),
  };
}

interface NativeRequest extends PreparedRequest {
  native: NativeLabelCandidate;
}

const randomNonce = () => randomBytes(9).toString('hex');

async function pool<T>(items: readonly T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
    }),
  );
}

/** The native AI engine: a NativeEngine that also reports whether it left candidates unjudged. */
export interface NativeAiEngine extends NativeEngine {
  /**
   * `['ai']` once a candidate went unjudged (a failed request, the candidate cap, a call cap or
   * the time budget left it unsent, candidate selection threw, or the engine disabled itself), else `[]`.
   * Cumulative for the instance. An invalid model answer is not a gap (ADR 0026).
   */
  incompleteFamilies(): readonly OptInFamily[];
}

/**
 * AI judges for native screens: judgment calls deterministic checks can't make (does this
 * label say what the control does?). Runs only when `ai.provider` is not `none` and the
 * `native-label-quality` judge is enabled (`ai.judges` empty or listing it), like the web
 * judges. Deterministic code picks up to 20 labeled controls and images per screen; each becomes
 * one schema-constrained question with the versioned prompt, the app's text inside the data
 * block only. Findings are `likely` or `needs-review`, never `violation`; call caps, the time
 * budget and prompt-injection hardening are the same as for web judges.
 *
 * Gaps are also reported per screen through `ctx.reportIncomplete` (ADR 0026, decision 49):
 * `time-budget` when the time budget left a candidate unsent or cut its request; `cap` with the
 * judge's rule id when the screen had more than `MAX_NATIVE_LABEL_CANDIDATES` labels or
 * `ai.maxCallsPerPage` alone cut the screen's candidates; `incomplete`
 * otherwise. A failed request or candidate selection throwing carries the judge's rule id;
 * `ai.maxCallsPerScan` (also when it cut together with the per-screen cap) and the engine
 * disabled after a fatal provider error carry none, so they cover every finding of the engine
 * on the screen.
 */
export function createNativeAiEngine(
  config: ClearA11yConfig,
  provider: AiProvider,
): NativeAiEngine {
  const options = parseAiOptions(config.ai);
  const enabled =
    options.provider !== 'none' &&
    (options.judges.length === 0 || options.judges.includes(nativeLabelJudge.id));
  let calls = 0;
  let disabledReason: string | undefined;
  // Set once any candidate this engine should have judged went unjudged (ADR 0026).
  let incomplete = false;

  return {
    name: NATIVE_AI_ENGINE_NAME,
    incompleteFamilies: () => (incomplete ? ['ai'] : []),
    async run(ctx: ScreenContext): Promise<Finding[]> {
      // Off, or the `none` provider: the run has no AI family here, so nothing is incomplete.
      if (!enabled || !provider.available) return [];
      const ruleId = ruleIdOf(nativeLabelJudge);
      // Without a rule id the gap covers every finding of the engine on this screen (claim less).
      const report = (reason: IncompletePageReason, judge = true) =>
        ctx.reportIncomplete?.(reason, judge ? { ruleId } : undefined);
      if (disabledReason) {
        ctx.log.debug('ai native judges disabled for this scan', { reason: disabledReason });
        incomplete = true;
        report('incomplete', false);
        return [];
      }
      const { capture } = ctx;
      const images = options.images && provider.supportsImages !== false;
      const started = Date.now();
      const budgetMs = options.budgetMs ?? Math.max(5_000, Math.floor(ctx.config.timeoutMs * 0.8));
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), budgetMs);
      try {
        // 1. Deterministic candidate selection from the default snapshot.
        const saveScreenshots = ctx.config.output.screenshots;
        let candidates: NativeLabelCandidate[] = [];
        let capped = false;
        try {
          const crop =
            images || saveScreenshots
              ? snapshotCropper(capture.default, (err) =>
                  ctx.log.debug('ai native-label-quality: screenshot crop failed', {
                    error: String(err),
                  }),
                )
              : undefined;
          candidates = selectNativeLabelCandidates(capture, {
            ...(crop ? { crop } : {}),
            capped: () => {
              capped = true;
            },
          });
        } catch (err) {
          ctx.log.warn('ai native-label-quality: candidate selection failed', {
            error: String(err),
          });
          incomplete = true;
          report('incomplete');
        }
        if (capped) {
          // More labels than MAX_NATIVE_LABEL_CANDIDATES: the rest stay unjudged on this screen.
          incomplete = true;
          report('cap');
        }
        const prepared: NativeRequest[] = candidates.map((c) => ({
          native: c,
          ...prepareRequest(
            { ...nativeLabelJudge, wcag: nativeLabelWcag(c) },
            toCandidate(c, images),
            options,
            randomNonce(),
          ),
        }));

        const scanLeft = options.maxCallsPerScan - calls;
        const pageCap = Math.min(options.maxCallsPerPage, scanLeft);
        const toSend = prepared.slice(0, Math.max(0, pageCap));
        if (prepared.length > toSend.length) {
          incomplete = true;
          // The per-screen cap alone cut the judge's candidates: `cap` for its rule. The scan cap
          // cut them (alone or with the per-screen cap): `incomplete` for the whole engine.
          if (prepared.length > scanLeft) report('incomplete', false);
          else report('cap');
          ctx.log.info('ai native judges: candidate cap reached', {
            candidates: prepared.length,
            sent: toSend.length,
          });
        }
        calls += toSend.length;
        // Over the cap: guard-flagged candidates still get their deterministic finding.
        const outcomes = new Map<NativeRequest, JudgeOutcome>();
        for (const p of prepared.slice(toSend.length)) {
          outcomes.set(p, { kind: 'error', error: 'not sent: call cap reached' });
        }

        // 2. Model requests (no device access), a few in flight at a time.
        let warned = false;
        await pool(toSend, options.concurrency, async (p) => {
          if (deadline.signal.aborted || disabledReason) {
            const budget = deadline.signal.aborted;
            outcomes.set(p, {
              kind: 'error',
              error: budget ? 'not sent: time budget used' : 'not sent: AI judges disabled',
            });
            incomplete = true;
            if (budget) report('time-budget');
            else report('incomplete', false);
            return;
          }
          try {
            const res = await provider.complete({ ...p.request, signal: deadline.signal });
            const parsed = parseVerdict(res.text);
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
            report(deadline.signal.aborted ? 'time-budget' : 'incomplete');
            if (err instanceof AiConfigError || (err instanceof AiProviderError && err.fatal)) {
              disabledReason = message;
            }
            if (!warned) {
              warned = true;
              ctx.log.warn('ai native-label-quality: model request failed', { error: message });
            }
          }
        });

        // 3. Map outcomes to findings (never violation; needs-review carries a question).
        const page = { url: capture.url, state: ctx.state, viewport: capture.device };
        const findings: Finding[] = [];
        let shots = 0;
        for (const p of prepared) {
          const f = verdictToFinding({
            judge: p.judge,
            candidate: p.candidate,
            outcome: outcomes.get(p) ?? { kind: 'error', error: 'no outcome' },
            ...(p.injection ? { injection: p.injection } : {}),
            page,
            provider: provider.name,
            likelyThreshold: options.likelyThreshold,
            reportUncertain: options.reportUncertain,
            recommend: options.recommend,
          });
          if (!f) continue;
          f.evidence.axTree = describeNativeNode(p.native.node);
          const crop = p.native.crop;
          if (f.tier === 'likely' && crop && saveScreenshots && shots < MAX_SCREENSHOTS) {
            try {
              f.evidence.screenshot = await ctx.artifacts.save(
                `${f.ruleId.replace('/', '-')}-${shots + 1}`,
                crop,
                'png',
              );
              shots++;
            } catch (err) {
              ctx.log.debug('ai native-label-quality: saving a screenshot failed', {
                error: String(err),
              });
            }
          }
          findings.push(f);
        }
        ctx.log.debug('ai native judges done', {
          url: capture.url,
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
