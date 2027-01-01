import {
  familyOfEngine,
  isGapReason,
  type Finding,
  type FlowRun,
  type FlowScanRecord,
  type IncompletePage,
  type IncompletePageReason,
  type ScanError,
  type ScanResult,
  type SkippedControl,
} from '@clear-a11y/core';

/**
 * The flow view of a report (ADR 0035, section 5): each recorded flow run in `ScanResult.flows`,
 * turned into plain words for the HTML, Markdown and SARIF reports. Pure. Everything here comes
 * from the result, which the runner redacted before any report saw it, so a typed value can only
 * appear as its placeholder (ADR 0036, section 4).
 */

/**
 * How much of a scan step was checked. There is no "fully checked": automated checks cover only
 * part of WCAG, and a step where an engine didn't run or didn't finish is `partly-checked`.
 */
export type FlowScanCoverage = 'every-engine' | 'partly-checked' | 'not-scanned';

/** An engine that did not run, or did not finish, at a scan step, and why. */
export interface FlowEngineGap {
  engine: string;
  reason: string;
}

export interface FlowScanView {
  /** Step number in the flow file, from 1. */
  step: number;
  /** The page state its findings carry: `<flow id>/<state label>`. */
  state: string;
  coverage: FlowScanCoverage;
  /** A short status in words: "Scanned by every engine", "Partly checked", "Not scanned". */
  label: string;
  /** One sentence that says what the label means for this step. */
  explanation: string;
  url?: string;
  /** Findings of this step (its state, at the flow's viewport), in the order given. */
  findings: Finding[];
  /** Engines that did not run here (`enginesNotRun`), each with why. */
  enginesNotRun: FlowEngineGap[];
  /** Engines that ran but did not finish here (`incompletePages` gaps), each with why. */
  enginesIncomplete: FlowEngineGap[];
  /** Why no replay of this step was made for the engines that change the page. */
  replaysSkipped?: string;
  /** Replays of this step: the limit it had, how many were made and how many failed. */
  replays?: { limit: number; used: number; failed: number };
  /**
   * The replays in words: "2 of 3 replays used", with the failed ones and, when engines did not
   * run, the setting that would run them (ADR 0035, Amendment 2).
   */
  replaysSaid?: string;
  /** Controls the state explorer never activates on this page, by accessible name. */
  skippedControls: SkippedControl[];
  /** Scan errors recorded at this step. */
  errors: ScanError[];
}

export interface FlowView {
  /** Position in `ScanResult.flows`, from 1. HTML anchors are `flow-<n>`. */
  n: number;
  id: string;
  name: string;
  file?: string;
  viewport: string;
  status: FlowRun['status'];
  /** "Finished", "Stopped at step 4" or "Did not start". */
  statusLabel: string;
  /** Why it stopped or didn't start. */
  reason?: string;
  /** The steps that ran, described with placeholders only. */
  steps: FlowRun['steps'];
  scans: FlowScanView[];
  /** Scan steps scanned. */
  scanned: number;
  /** Scanned steps where an engine did not run or did not finish. */
  partly: number;
  /** One sentence: how the flow ended and how many scan steps were scanned. */
  summary: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `text` ending in a full stop, unless it already ends in `.`, `!` or `?`. Pure. */
export function sentence(text: string): string {
  const trimmed = text.trimEnd();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** The setting that sets how many replays each scan step may make (ADR 0035, Amendment 2). */
export const REPLAY_SETTING = 'flows.maxReplaysPerScan';

/** The runner's checks that join engines, as `enginesNotRun` names them, in words. */
const JOIN_STEPS: Readonly<Record<string, string>> = {
  'hover-links': 'the check of links shown on hover',
  'tab-walk-zoom': 'the Tab walk at 400% zoom and with larger text',
  'bypass-navigation': 'the check for a way to skip repeated navigation',
};

/** The runner's text spacing journey check, as `enginesNotRun` names it (ADR 0035, Amendment 6). */
const TEXT_SPACING_JOURNEY = 'text-spacing-journey';

/**
 * Why an engine (or one of the runner's joined checks) listed in a scan step's `enginesNotRun`
 * did not run there. The record names it only, so the reason follows the runner's rules
 * (`planFlowStep`, ADR 0035 section 4 and Amendment 2, ADR 0036 section 4). Pure.
 */
export function engineNotRunReason(
  engine: string,
  scan: Pick<FlowScanRecord, 'replaysSkipped' | 'replays'>,
): string {
  const family = familyOfEngine(engine);
  if (family === 'ai' || family === 'persona') {
    return 'it sends page content to a model, and flow pages are never sent to one';
  }
  if (engine === TEXT_SPACING_JOURNEY) {
    // ADR 0035, Amendment 6: it replays the journey itself, last, and only above the default limit.
    const it =
      'it is the text spacing journey check, which replays the flow with text spacing applied';
    if (scan.replaysSkipped !== undefined) return `${it}, and no replay of this step was made`;
    return `${it}. It runs only at the flow's last scan step that gets replays, when ${REPLAY_SETTING} is above 3 and replays are left after the engines and the other joined checks. Raising ${REPLAY_SETTING} in your configuration runs it`;
  }
  const what = JOIN_STEPS[engine];
  const it = what ? `it is ${what}, which changes the page` : 'it changes the page';
  if (scan.replaysSkipped !== undefined) {
    return `${it}, so it needs a replay of this step, and no replay was made`;
  }
  if (scan.replays?.limit === 0) {
    return `${it}, so it needs a replay of this step, and ${REPLAY_SETTING} is 0`;
  }
  const limit = scan.replays ? ` (${scan.replays.limit} at this step)` : '';
  return `${it}, so it needs a replay of this step, and none was left for it${limit}, or its replay failed, or it does not run at flow steps. When the replays ran out, raising ${REPLAY_SETTING} in your configuration runs it`;
}

/** A scan step's replays in words (ADR 0035, Amendment 2). Pure. */
export function replaysSaid(
  replays: { limit: number; used: number; failed: number },
  notRun: number,
): string {
  const hint =
    notRun > 0 && replays.used >= replays.limit
      ? `. A higher ${REPLAY_SETTING} in your configuration would run more engines here`
      : '';
  if (replays.limit === 0) return `No replays at this step${hint}`;
  const failed = replays.failed ? `, ${replays.failed} of them failed` : '';
  return `${replays.used} of ${plural(replays.limit, 'replay')} used${failed}${hint}`;
}

const INCOMPLETE_REASON: Readonly<Record<IncompletePageReason, string>> = {
  'time-budget': 'it ran out of its time budget',
  cap: 'it reached a limit and left some items unchecked',
  incomplete: 'it did not finish its work',
  'too-little-text': 'the page had too little text to judge',
};

/** Why an engine did not finish, from its `incompletePages` entries at the step. Pure. */
function incompleteReason(entries: readonly IncompletePage[]): string {
  const reasons = [...new Set(entries.map((e) => e.reason))].map((r) => INCOMPLETE_REASON[r]);
  const rules = [...new Set(entries.flatMap((e) => (e.ruleId ? [e.ruleId] : [])))];
  const whole = entries.some((e) => !e.ruleId);
  return `${reasons.join('; ')}${!whole && rules.length ? ` (rules: ${rules.join(', ')})` : ''}`;
}

function scanView(
  run: FlowRun,
  scan: FlowScanRecord,
  result: Pick<ScanResult, 'findings' | 'errors' | 'incompletePages'>,
): FlowScanView {
  // States opened at the step are written under it: `checkout/basket>dialog:open#terms`.
  const here = (p: { state: string; viewport: string }) =>
    (p.state === scan.state || p.state.startsWith(`${scan.state}>`)) && p.viewport === run.viewport;
  const base = {
    step: scan.step,
    state: scan.state,
    ...(scan.url !== undefined ? { url: scan.url } : {}),
    ...(scan.replaysSkipped !== undefined ? { replaysSkipped: scan.replaysSkipped } : {}),
    ...(scan.replays !== undefined
      ? {
          replays: { ...scan.replays },
          replaysSaid: replaysSaid(
            scan.replays,
            // Engines that send page content to a model never run here, whatever the limit, and
            // a step with no replay made (Amendment 1) gets none from a higher limit either.
            (scan.replaysSkipped !== undefined ? [] : (scan.enginesNotRun ?? [])).filter((e) => {
              const family = familyOfEngine(e);
              return family !== 'ai' && family !== 'persona';
            }).length,
          ),
        }
      : {}),
    skippedControls: [...(scan.skippedControls ?? [])],
  };
  if (scan.status === 'not-scanned') {
    const why =
      run.status === 'not-started'
        ? 'the flow did not start'
        : run.stopped?.step === scan.step
          ? 'the flow stopped at this step'
          : `the flow stopped at step ${run.stopped?.step ?? 0}, before this step`;
    return {
      ...base,
      coverage: 'not-scanned',
      label: 'Not scanned',
      explanation: `Not scanned: ${why}. It has no findings because nothing checked it.`,
      findings: [],
      enginesNotRun: [],
      enginesIncomplete: [],
      errors: result.errors.filter((e) => here(e)),
    };
  }
  const notRun = scan.enginesNotRun ?? [];
  const enginesNotRun = notRun.map((engine) => ({
    engine,
    reason: engineNotRunReason(engine, scan),
  }));
  const gaps = new Map<string, IncompletePage[]>();
  for (const entry of result.incompletePages ?? []) {
    if (!here(entry) || !isGapReason(entry.reason) || notRun.includes(entry.engine)) continue;
    gaps.set(entry.engine, [...(gaps.get(entry.engine) ?? []), entry]);
  }
  const enginesIncomplete = [...gaps.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([engine, entries]) => ({ engine, reason: incompleteReason(entries) }));
  const errors = result.errors.filter((e) => here(e));
  const findings = result.findings.filter((f) => here(f.page));
  const partly = enginesNotRun.length > 0 || enginesIncomplete.length > 0 || errors.length > 0;
  if (!partly) {
    return {
      ...base,
      coverage: 'every-engine',
      label: 'Scanned by every engine',
      explanation: `Every engine of this scan ran here and finished: ${plural(findings.length, 'finding')}.`,
      findings,
      enginesNotRun,
      enginesIncomplete,
      errors,
    };
  }
  const gapsSaid = [
    ...(enginesNotRun.length ? [`${plural(enginesNotRun.length, 'engine')} did not run`] : []),
    ...(enginesIncomplete.length
      ? [`${plural(enginesIncomplete.length, 'engine')} did not finish`]
      : []),
    ...(errors.length ? [plural(errors.length, 'error')] : []),
  ].join(', ');
  return {
    ...base,
    coverage: 'partly-checked',
    label: 'Partly checked',
    explanation: `Partly checked: ${gapsSaid}. ${
      findings.length === 0
        ? 'The engines that ran found nothing'
        : `Its ${plural(findings.length, 'finding')} ${findings.length === 1 ? 'comes' : 'come'} only from the engines that ran`
    }, so barriers the others look for may be missing.`,
    findings,
    enginesNotRun,
    enginesIncomplete,
    errors,
  };
}

/** One flow run as a view. Pure. */
export function flowView(
  run: FlowRun,
  n: number,
  result: Pick<ScanResult, 'findings' | 'errors' | 'incompletePages'>,
): FlowView {
  const scans = run.scans.map((scan) => scanView(run, scan, result));
  const scanned = scans.filter((s) => s.coverage !== 'not-scanned').length;
  const partly = scans.filter((s) => s.coverage === 'partly-checked').length;
  const counted = `${scanned} of ${plural(scans.length, 'scan step')} scanned${partly ? `, ${partly} of them only partly checked` : ''}.`;
  const reason =
    run.status === 'completed' ? undefined : (run.stopped?.reason ?? 'no reason given');
  const statusLabel =
    run.status === 'completed'
      ? 'Finished'
      : run.status === 'stopped'
        ? `Stopped at step ${run.stopped?.step ?? 0}`
        : 'Did not start';
  const summary =
    run.status === 'completed'
      ? `Finished: every step ran. ${counted}`
      : `${statusLabel}: ${sentence(reason ?? '')} ${counted}`;
  return {
    n,
    id: run.id,
    name: run.name,
    ...(run.file !== undefined ? { file: run.file } : {}),
    viewport: run.viewport,
    status: run.status,
    statusLabel,
    ...(reason !== undefined ? { reason } : {}),
    steps: run.steps,
    scans,
    scanned,
    partly,
    summary,
  };
}

/** Every flow run of the result as a view, in result order. Empty when no flow ran. Pure. */
export function flowViews(
  result: Pick<ScanResult, 'flows' | 'findings' | 'errors' | 'incompletePages'>,
): FlowView[] {
  return (result.flows ?? []).map((run, i) => flowView(run, i + 1, result));
}

/** "Finished", "stopped" or "did not start", for counts. Pure. */
export function flowCounts(views: readonly FlowView[]): string {
  const finished = views.filter((v) => v.status === 'completed').length;
  const stopped = views.filter((v) => v.status === 'stopped').length;
  const notStarted = views.filter((v) => v.status === 'not-started').length;
  return [
    `${finished} finished`,
    ...(stopped ? [`${stopped} stopped`] : []),
    ...(notStarted ? [`${notStarted} did not start`] : []),
  ].join(', ');
}

/**
 * The flow summary as plain properties for SARIF's run property bag: no results are added, so a
 * flow that stopped is never a finding. Pure.
 */
export function flowSarifProperties(views: readonly FlowView[]) {
  return views.map((v) => ({
    id: v.id,
    name: v.name,
    ...(v.file !== undefined ? { file: v.file } : {}),
    viewport: v.viewport,
    status: v.status,
    summary: v.summary,
    ...(v.reason !== undefined ? { reason: v.reason } : {}),
    steps: v.steps.map((s) => ({ step: s.step, description: s.description })),
    scans: v.scans.map((s) => ({
      step: s.step,
      state: s.state,
      coverage: s.coverage,
      summary: s.explanation,
      findings: s.findings.length,
      ...(s.enginesNotRun.length ? { enginesNotRun: s.enginesNotRun } : {}),
      ...(s.enginesIncomplete.length ? { enginesIncomplete: s.enginesIncomplete } : {}),
      ...(s.replaysSkipped !== undefined ? { replaysSkipped: s.replaysSkipped } : {}),
      ...(s.replays !== undefined ? { replays: s.replays } : {}),
      ...(s.skippedControls.length ? { skippedControls: s.skippedControls } : {}),
    })),
  }));
}
