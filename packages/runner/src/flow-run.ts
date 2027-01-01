import { nullArtifactSink, type Logger, type ScreenshotMasking } from '@clear-a11y/browser';
import {
  describeFlowStep,
  FLOW_LIMITS,
  flowState,
  parseFlow,
  formatFlowIssues,
  type ClearA11yConfig,
  type Flow,
  type FlowControlSeen,
  type FlowRun,
  type FlowScanRecord,
  type IncompletePage,
  type RedactionSet,
} from '@clear-a11y/core';
import {
  flowPageOriginProblem,
  FlowStepError,
  replayFlow,
  type ClickLeaf,
  type ReplayFlowOptions,
} from '@clear-a11y/crawler';
import {
  flowStopMessage,
  flowViewports,
  loadFlowFiles,
  notStartedRun,
  prepareFlows,
  readFlowSecrets,
  scanSteps,
  secretNames,
  shortValueWarnings,
  type FlowFileProblem,
  type PreparedFlow,
} from './flows.js';
import {
  createStepRestorer,
  flowDeadlineExtensionMs,
  flowTypes,
  mostReplaysPerViewport,
  stepReplayBudgetMs,
  stepReplays,
} from './flow-restore.js';
import { flowScreenshotMasking, maskingSummary } from './flow-screenshots.js';
import type { CollectedScan, Scanner } from './scan.js';
import { flowFormJourneyFindings, flowPressesBetween, type PageFormView } from './form-journey.js';
import { runTextSpacingJourney, textSpacingJourneyEnabled } from './text-spacing-journey.js';
import { journeyPageReads } from './text-spacing-journey-page.js';

/** Flows read, checked and resolved before the scan starts (ADR 0036: before the first step). */
export interface FlowSetup {
  prepared: PreparedFlow[];
  /** Flow files that could not be read or aren't valid flows. */
  problems: FlowFileProblem[];
  redaction: RedactionSet;
  /** Notes for the log: a missing secrets file, short values (placeholders named, never values). */
  warnings: string[];
}

export interface FlowSetupInput {
  config: Pick<ClearA11yConfig, 'flows'>;
  /** Flows given inline: objects or JSON text (tests, and later the MCP server). */
  inline?: readonly unknown[];
  env: Readonly<Record<string, string | undefined>>;
  cwd?: string;
}

/**
 * Reads the named flow files (`config.flows.files`, which `--flow` adds to) and inline flows,
 * reads the secrets file only when a flow uses `${secret:}`, and resolves every placeholder.
 * Flows run only when named: nothing here looks for flow files.
 */
export async function setupFlows(input: FlowSetupInput): Promise<FlowSetup> {
  const cwd = input.cwd ?? process.cwd();
  const loaded = await loadFlowFiles(input.config.flows.files, cwd);
  const flows: { flow: Flow; file?: string }[] = [...loaded.flows];
  const problems = [...loaded.problems];
  for (const [i, value] of (input.inline ?? []).entries()) {
    const parsed = parseFlow(value);
    const name = `inline flow ${i + 1}`;
    if (!parsed.ok) {
      problems.push({
        file: name,
        message: `not a valid flow:\n${formatFlowIssues(parsed.issues)}`,
      });
    } else if (flows.some((f) => f.flow.id === parsed.flow.id)) {
      problems.push({ file: name, message: `flow id "${parsed.flow.id}" is already used` });
    } else {
      flows.push({ flow: parsed.flow });
    }
  }
  const warnings: string[] = [];
  const secrets = await readFlowSecrets(input.config.flows.secretsFile, secretNames(flows), cwd);
  if (secrets.ok && secrets.warning) warnings.push(secrets.warning);
  const { prepared, redaction } = prepareFlows(
    flows,
    { env: input.env, ...(secrets.ok ? { secrets: secrets.secrets } : {}) },
    secrets.ok ? undefined : secrets.error,
  );
  warnings.push(...shortValueWarnings(redaction));
  return { prepared, problems, redaction, warnings };
}

export interface RunFlowsOptions {
  allowedOrigins: readonly string[];
  log: Logger;
  signal?: AbortSignal;
}

/**
 * Replays each prepared flow at each of its viewports, from the start in a fresh browser context,
 * scanning the page at every `scan` step (`Scanner.scanFlowStep`). A step that fails stops that
 * flow there: scan steps already done keep their findings, the run records a scan error, and the
 * flow record lists the remaining scan steps as not scanned. A failed step is never a finding.
 */
export async function runFlows(
  scanner: Scanner,
  setup: Pick<FlowSetup, 'prepared' | 'problems'> & Partial<Pick<FlowSetup, 'redaction'>>,
  options: RunFlowsOptions,
): Promise<{ collected: CollectedScan; runs: FlowRun[] }> {
  const { config, session } = scanner;
  const firstViewport = config.viewports[0]?.name ?? 'desktop';
  const collected: CollectedScan = { findings: [], pages: [], errors: [], resolved: [] };
  const incompletePages: IncompletePage[] = [];
  const runs: FlowRun[] = [];

  for (const problem of setup.problems) {
    collected.errors.push({
      url: problem.file,
      state: 'default',
      viewport: firstViewport,
      engine: 'flow',
      message: `${problem.file}: ${problem.message}`,
    });
  }

  // Replays per `scan` step and viewport: only the user's config sets it (ADR 0035, Amendment 2).
  const replayLimit = config.flows.maxReplaysPerScan;
  // The text spacing journey check runs when engine-visual's text spacing checks do (Amendment 6).
  const journeyEnabled = textSpacingJourneyEnabled(scanner.engines, config.visual);
  for (const prepared of setup.prepared) {
    const { flow } = prepared;
    const viewports = flowViewports(flow, config.viewports);
    const warning = replayWarning(flow, replayLimit, viewports.length);
    if (warning && prepared.problem === undefined) options.log.warn(warning);
    if (viewports.length === 0) {
      const reason = `none of the flow's viewports (${(flow.viewports ?? []).join(', ')}) is configured`;
      runs.push(notStartedRun(prepared, firstViewport, reason));
      collected.errors.push(flowError(flow, firstViewport, flowStopMessage(flow, -1, reason)));
      continue;
    }
    for (const viewport of viewports) {
      if (prepared.problem !== undefined || prepared.values === undefined) {
        const reason = prepared.problem ?? 'its values could not be resolved';
        runs.push(notStartedRun(prepared, viewport.name, reason));
        collected.errors.push(flowError(flow, viewport.name, flowStopMessage(flow, -1, reason)));
        continue;
      }
      options.signal?.throwIfAborted();
      options.log.info(`replaying flow "${flow.id}"`, { viewport: viewport.name });
      const steps: FlowRun['steps'] = [];
      const scans = new Map<number, FlowScanRecord>(
        scanSteps(flow).map(({ step, index }) => [
          index,
          { step: index + 1, state: flowState(flow, step), status: 'not-scanned' },
        ]),
      );
      const opened = await session
        .newPage(viewport, { signedOut: flow.startSignedOut === true })
        .catch((err: unknown) => {
          const reason = `the browser could not open a page: ${err instanceof Error ? err.message : String(err)}`;
          runs.push(notStartedRun(prepared, viewport.name, reason));
          collected.errors.push(flowError(flow, viewport.name, flowStopMessage(flow, -1, reason)));
          return undefined;
        });
      if (!opened) continue;
      let lastUrl = flow.start;
      const values = prepared.values;
      // What each click and targeted press acted on in this live run, by step number from 0: the
      // names that decide whether a step may be replayed (Amendment 1). Page data, only
      // compared, never logged or reported.
      const seen = new Map<number, FlowControlSeen>();
      // The element each click of this live run landed on, as a path from its target: the text
      // spacing replays click the same ones (Amendment 6). Page structure only, never logged.
      const clickLeaves = new Map<number, ClickLeaf | null>();
      // The forms of each step scanned in this run, in the flow's order: the journey the 3.3.7 and
      // 3.3.4 checks follow once the run ends (`flowFormJourneyFindings`).
      const formSteps: PageFormView[] = [];
      // The flow step number of each of `formSteps`: what the recording pressed between two of
      // them decides whether the later one is a deletion's result (3.3.4).
      const formStepIndex: number[] = [];
      // The text spacing journey check runs once per flow and viewport (Amendment 6).
      let journeyPassed = false;
      try {
        // `deadline` moves later after a scan step whose replays took time: replay work has its
        // own budget per step (`stepReplayBudgetMs`), so it never eats the later steps' time.
        // `runFlowSteps` reads it before each step.
        const flowOptions: ReplayFlowOptions = {
          values,
          allowedOrigins: options.allowedOrigins,
          ...(options.signal ? { signal: options.signal } : {}),
          deadline: Date.now() + flowBudgetMs(flow, config.timeoutMs),
          onControl: (index, control) => {
            seen.set(index, control);
          },
          onClickLeaf: (index, leaf) => {
            clickLeaves.set(index, leaf);
          },
          onStep: (step, index) => {
            steps.push({ step: index + 1, description: describeFlowStep(step) });
            options.log.debug(`flow "${flow.id}" step ${index + 1}: ${describeFlowStep(step)}`);
          },
          onScan: async (step, index) => {
            const state = flowState(flow, step);
            const before = opened.page.url();
            const scanStart = Date.now();
            // Fresh copies of this step for the engines that change the page: the flow replayed
            // from its start in a new browser context, a few times at most (ADR 0035, section 4),
            // and none when an earlier step pressed a commit-like control or one the check can't
            // judge (Amendment 1).
            const plan = stepReplays(flow, index, replayLimit, seen);
            // The journey check goes to the last `scan` step that gets replays, as far as the
            // flow shows from here: no later one may be replayed (Amendment 6). If the live run
            // later finds a commit-like name and that step gets none, the check is listed not
            // run there.
            const journeyHere =
              journeyEnabled && !journeyPassed && !laterStepReplays(flow, index, replayLimit, seen);
            if (journeyHere) journeyPassed = true;
            if (plan.skipped && plan.replays === 0 && flow.restore === undefined) {
              options.log.warn(
                `flow "${flow.id}" step ${index + 1}: no replays of this step: ${plan.skipped}`,
              );
            }
            const restorer = createStepRestorer({
              session,
              flow,
              index,
              viewport,
              stepUrl: before,
              values,
              allowedOrigins: options.allowedOrigins,
              limit: plan.replays,
              // The clock starts once the live engines are done (`StepRestore.start`).
              budgetMs: stepReplayBudgetMs(plan.replays, config.timeoutMs),
              ...(options.signal ? { signal: options.signal } : {}),
              log: options.log,
            });
            // Screenshots of a flow that typed a value could show it: each one masks the fields
            // and the elements whose text shows a value, and only masked images are stored
            // (ADR 0036, section 4). Without the redaction set none are stored.
            const masking: ScreenshotMasking | undefined =
              prepared.usesPlaceholders && setup.redaction
                ? flowScreenshotMasking(setup.redaction)
                : undefined;
            let r: Awaited<ReturnType<Scanner['scanFlowStep']>>;
            try {
              r = await scanner.scanFlowStep(opened.page, {
                state,
                viewport,
                ...(masking
                  ? { masking }
                  : prepared.usesPlaceholders
                    ? { artifacts: nullArtifactSink }
                    : {}),
                restorer,
                ...(journeyHere
                  ? {
                      journey: {
                        run: (gate) =>
                          runTextSpacingJourney({
                            flow,
                            scanIndex: index,
                            viewport: viewport.name,
                            gate,
                            reads: journeyPageReads,
                            clickLeaves,
                          }),
                      },
                    }
                  : {}),
              });
            } finally {
              // Every context a replay opened is closed before the flow goes on.
              await restorer.close();
              if (flowOptions.deadline !== undefined) {
                flowOptions.deadline += flowDeadlineExtensionMs(
                  Date.now() - scanStart,
                  plan.replays,
                  config.timeoutMs,
                );
              }
            }
            const shots = masking ? maskingSummary(masking) : undefined;
            if (shots) options.log.info(`flow "${flow.id}" step ${index + 1}: ${shots}`);
            if (restorer.failures.length) {
              options.log.warn(
                `flow "${flow.id}" step ${index + 1}: ${restorer.failures.length} replay(s) of the step failed`,
                { reasons: restorer.failures },
              );
            }
            // A page that navigated while it was scanned (a late redirect) isn't the step the
            // findings would be labelled with: they are dropped and the flow stops here.
            const moved = pageChangedProblem(before, opened.page.url(), options.allowedOrigins);
            if (moved) throw new FlowStepError(moved);
            collected.findings.push(...r.findings);
            for (const view of r.formViews ?? []) {
              formSteps.push(view);
              formStepIndex.push(index);
            }
            collected.pages.push(...r.pages);
            collected.errors.push(...r.errors);
            collected.resolved.push(...(r.resolved ?? []));
            incompletePages.push(...(r.incompletePages ?? []));
            scans.set(index, {
              step: index + 1,
              state,
              status: 'scanned',
              url: opened.page.url(),
              ...(r.enginesNotRun.length ? { enginesNotRun: r.enginesNotRun } : {}),
              ...(plan.skipped ? { replaysSkipped: plan.skipped } : {}),
              ...(r.skippedControls.length ? { skippedControls: r.skippedControls } : {}),
              replays: { limit: plan.replays, used: restorer.used, failed: restorer.failed },
            });
          },
        };
        const result = await replayFlow(opened.page, flow, flowOptions);
        lastUrl = opened.page.url() || lastUrl;
        // Steps scanned before a stop still form a journey: their forms are followed too.
        collected.findings.push(
          ...flowFormJourneyFindings(
            formSteps,
            formStepIndex.map((from, i) =>
              flowPressesBetween(flow.steps, from, formStepIndex[i + 1] ?? from, seen),
            ),
          ),
        );
        const run: FlowRun = {
          id: flow.id,
          name: flow.name,
          ...(prepared.file !== undefined ? { file: prepared.file } : {}),
          viewport: viewport.name,
          status: result.ok ? 'completed' : 'stopped',
          steps,
          ...(result.ok ? {} : { stopped: { step: result.step + 1, reason: result.reason } }),
          scans: [...scans.values()],
        };
        runs.push(run);
        if (!result.ok) {
          const message = flowStopMessage(flow, result.step, result.reason);
          options.log.warn(message);
          collected.errors.push({ ...flowError(flow, viewport.name, message), url: lastUrl });
        }
      } finally {
        await opened.close().catch(() => undefined);
      }
    }
  }
  if (incompletePages.length) collected.incompletePages = incompletePages;
  return { collected, runs };
}

/**
 * The log line before a flow runs when it may replay more than the default 3 times at a step
 * (ADR 0035, Amendment 2): the flow, the most replays it may make in the run (viewports × the
 * `scan` steps a replay may be made for × the limit), and, when it types into a field, that each
 * replay repeats the sign-in. Names the flow by id only, never a typed value. Undefined when the
 * limit is the default or lower, or the flow can make no replay. Pure.
 */
export function replayWarning(
  flow: Pick<Flow, 'id' | 'restore' | 'steps'>,
  limit: number,
  viewports: number,
): string | undefined {
  if (limit <= FLOW_LIMITS.defaultReplaysPerScan || viewports <= 0) return undefined;
  const most = viewports * mostReplaysPerViewport(flow, limit);
  if (most === 0) return undefined;
  const signIn = flowTypes(flow)
    ? ' Each replay repeats the journey from its start, including what it types, so a sign-in is repeated each time: use a test account, or start from `auth.storageState`.'
    : ' Each replay repeats the journey from its start.';
  return `flow "${flow.id}" may be replayed up to ${most} times in this run (flows.maxReplaysPerScan is ${limit}).${signIn}`;
}

/**
 * Whether a `scan` step after step `index` may get replays, judged from the flow file and what the
 * live run read so far (`stepReplays`): when none may, step `index` is the last `scan` step that
 * gets replays, where the text spacing journey check runs (ADR 0035, Amendment 6). Pure.
 */
export function laterStepReplays(
  flow: Pick<Flow, 'restore' | 'steps'>,
  index: number,
  limit: number,
  seen?: ReadonlyMap<number, FlowControlSeen>,
): boolean {
  return flow.steps.some(
    (step, j) => j > index && step.do === 'scan' && stepReplays(flow, j, limit, seen).replays > 0,
  );
}

function flowError(flow: Flow, viewport: string, message: string) {
  return { url: flow.start, state: flow.id, viewport, engine: 'flow', message };
}

/**
 * How long one flow's own steps may take at one viewport, in milliseconds: `timeoutMs` (the limit
 * for each page and state) once for its steps and once per `scan` step for the engines on the live
 * page, so flow time counts toward the same limit as the pages it scans (ADR 0035, section 5).
 * Each step's replays have their own budget on top (`stepReplayBudgetMs`), and the flow's deadline
 * moves past the time they took (`flowDeadlineExtensionMs`). Pure.
 */
export function flowBudgetMs(flow: Pick<Flow, 'steps'>, timeoutMs: number): number {
  return timeoutMs * (1 + flow.steps.filter((s) => s.do === 'scan').length);
}

/**
 * Why the findings of a scan step can't be kept: the page went to another address (not only
 * another `#fragment`) or off the allowed origins while it was scanned. Pure.
 */
export function pageChangedProblem(
  before: string,
  after: string,
  allowedOrigins: readonly string[],
): string | undefined {
  const off = flowPageOriginProblem(after, allowedOrigins);
  if (off) return `while it was scanned, ${off}`;
  const strip = (u: string) => u.split('#')[0] ?? u;
  if (strip(before) !== strip(after)) {
    return 'the page went to another address while it was scanned; its findings were not kept';
  }
  return undefined;
}
