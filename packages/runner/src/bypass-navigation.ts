import { isOwnPageState, type Engine, type PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding, type FocusStop } from '@clear-a11y/core';
import { ENGINE_NAME as AT_ENGINE } from '@clear-a11y/engine-at';
import type { NavigationJump, NavigationJumps } from '@clear-a11y/engine-at/screen-reader-nav';
import {
  ENGINE_NAME as KEYBOARD_ENGINE,
  MIN_REPEATED_STOPS,
  rules as keyboardRules,
  type LeadingBlockView,
} from '@clear-a11y/engine-keyboard';
import type { CrossEngineStep } from './hover-links.js';
import { RUNNER_ENGINE } from './page-titles.js';

/**
 * Screen reader users past the repeated block (2.4.1, #206 lead 1). engine-keyboard counts any
 * heading after the start of the leading block as a way past it (H69), and never operates
 * headings or landmarks itself, so it records no pass for them and can't tell a heading in the
 * menu from one at the start of the content. engine-at has the virtual screen reader. Engines
 * never import each other, so the runner joins them: on a fresh load of the default state, at the
 * first viewport, it reads the leading block from the Tab order with engine-keyboard
 * (`readLeadingBlock`), and when that block has `MIN_REPEATED_STOPS` or more stops, no skip control,
 * no content before it and no `main` landmark after it, and keyboard's question was held back only
 * by a heading after the block's start, it presses "next heading" up to twice and "next main
 * landmark" once from the top with engine-at's virtual screen reader (`readNavigationJumps`):
 *
 * - A press that lands on real content past the block (outside the menu and after its start, not
 *   in navigation, banner, footer or complementary markup, with text): a page-level pass for
 *   `keyboard/skip-link-missing`, SC 2.4.1, on `html`, with `evidence.data.mechanism`
 *   `heading-navigation` or `main-navigation` (ADR 0003, Amendment 6).
 * - No press gets there, a heading after the block's start sits inside its menu, and no heading
 *   comes past the menu: the heading that held keyboard's question back is no way past the block
 *   (the stricter check), so the runner asks
 *   `keyboard/skip-link-missing` (`needs-review`) on the menu.
 * - Anything else (a heading past the block that takes more presses): nothing.
 *
 * These are sufficient techniques measured with a model of a screen reader, so the result is a
 * pass or a question, never a `violation`. Findings and passes name the runner.
 */

/** The rule the step records passes and questions for. */
export const BYPASS_NAVIGATION_RULE = 'keyboard/skip-link-missing';
/** Tab stops walked to find the leading block. */
export const BYPASS_WALK_STOPS = 30;
/** "Next heading" presses from the top: one or two commands should reach the content. */
export const HEADING_PRESSES = 2;
/** Confidence of the question, like keyboard's own `skip-link-missing` question. */
export const BYPASS_NAVIGATION_CONFIDENCE = 0.5;
/** Menu headings named in the message. */
const LISTED_HEADINGS = 3;
/** Characters of a phrase or heading kept in evidence. */
const TEXT_CHARS = 120;

/** What the page says about one landing of a navigation command (`readLandingFacts`). */
export interface LandingFacts {
  /** The landing's selector, as the jump gave it. */
  selector: string;
  /** Found on the page. */
  found: boolean;
  /**
   * Past the block: after the last stop of the block inside its navigation container, or outside
   * that container and after the block's first stop, in document order; for a block with no
   * navigation container, after its last stop.
   */
  pastBlock: boolean;
  /** Inside navigation, banner, footer, complementary or search markup: not the page's content. */
  inChrome: boolean;
  /** A heading (or inside one) for heading jumps, a `main` landmark for main jumps. */
  expectedKind: boolean;
  /** Has visible or screen reader text. */
  hasText: boolean;
}

/** What the page says about its headings next to the block (`readLandingFacts`). */
export interface BlockHeadingFacts {
  /** The block has a navigation container (not `body`, `html` or `main`) to tell its menu by. */
  menuBounded: boolean;
  /** Headings after the block's first stop, past its menu, that screen readers reach. */
  headingsPastBlock: number;
  /** Text of the headings after the block's first stop that sit in its menu, in document order. */
  menuHeadings: string[];
  /** One entry per landing asked about, in the order asked. */
  landings: LandingFacts[];
}

/** The parts of `LeadingBlockView` the decision reads. */
export type BlockView = Pick<
  LeadingBlockView,
  'stops' | 'open' | 'skipControl' | 'contentFirst' | 'mainAfterBlock' | 'headingAfterStart'
>;

/**
 * True when the block is worth the screen reader presses: `MIN_REPEATED_STOPS` or more navigation
 * stops from the top, no skip control (engine-keyboard follows those), no content before the block
 * (keyboard records that pass), no `main` landmark after it, and a heading after its start, the
 * only thing that kept keyboard's question back. Pure.
 */
export function needsNavigationCheck(block: BlockView): boolean {
  return (
    block.stops.length >= MIN_REPEATED_STOPS &&
    !block.skipControl &&
    !block.contentFirst &&
    !block.mainAfterBlock &&
    block.headingAfterStart
  );
}

/** A landing that reached the content past the block. Pure. */
export function reachesContent(jump: NavigationJump, facts: LandingFacts | undefined): boolean {
  return (
    !!jump.selector &&
    !!facts &&
    facts.found &&
    facts.pastBlock &&
    !facts.inChrome &&
    facts.expectedKind &&
    facts.hasText
  );
}

/** What the step concludes for one page. */
export type BypassNavigationVerdict =
  | { kind: 'pass'; mechanism: 'heading-navigation' | 'main-navigation'; jump: NavigationJump }
  | { kind: 'ask' }
  | { kind: 'none' };

/**
 * The step's decision (see the top of this file): a pass for the first heading press, else the
 * main landmark press, that reaches the content past the block; else a question when the block has
 * a navigation container, a heading after its start sits in it, and no heading screen readers
 * reach comes past it; else nothing. A block whose end the walk didn't
 * see and that has no navigation container can't be told from the content, so it gets nothing.
 * Pure.
 */
export function bypassNavigationVerdict(input: {
  block: BlockView;
  jumps: NavigationJumps | null;
  facts: BlockHeadingFacts;
}): BypassNavigationVerdict {
  const { block, jumps, facts } = input;
  if (!needsNavigationCheck(block)) return { kind: 'none' };
  if (block.open && !facts.menuBounded) return { kind: 'none' };
  const factsOf = (jump: NavigationJump) =>
    facts.landings.find((l) => l.selector === jump.selector);
  for (const jump of jumps?.headings.slice(0, HEADING_PRESSES) ?? [])
    if (reachesContent(jump, factsOf(jump)))
      return { kind: 'pass', mechanism: 'heading-navigation', jump };
  const main = jumps?.main;
  if (main && reachesContent(main, factsOf(main)))
    return { kind: 'pass', mechanism: 'main-navigation', jump: main };
  if (facts.menuBounded && facts.headingsPastBlock === 0 && facts.menuHeadings.length)
    return { kind: 'ask' };
  return { kind: 'none' };
}

const clip = (s: string) => (s.length > TEXT_CHARS ? `${s.slice(0, TEXT_CHARS - 1)}…` : s);

/** A jump as evidence. Pure. */
export function jumpEvidence(jump: NavigationJump): Record<string, unknown> {
  return {
    command: jump.command,
    press: jump.press,
    phrase: clip(jump.phrase),
    ...(jump.selector ? { landing: jump.selector } : {}),
  };
}

/** The pass's `evidence.data` (ADR 0003, Amendment 6). Pure. */
export function navigationPassData(
  verdict: Extract<BypassNavigationVerdict, { kind: 'pass' }>,
  block: BlockView,
): Record<string, unknown> {
  return {
    mechanism: verdict.mechanism,
    presses: verdict.jump.press,
    ...jumpEvidence(verdict.jump),
    leadingNavStops: block.stops.length,
  };
}

const quoteList = (names: readonly string[]) =>
  names
    .slice(0, LISTED_HEADINGS)
    .map((n) => `"${clip(n)}"`)
    .join(', ');

/** Where the screen reader commands landed, as a sentence. Pure. */
export function jumpsSentence(jumps: NavigationJumps | null): string {
  if (!jumps) return 'The virtual screen reader could not run on this page.';
  const parts: string[] = [];
  if (jumps.headings.length)
    parts.push(
      `"Next heading" from the top lands on ${jumps.headings
        .map((j) => `"${clip(j.phrase)}"`)
        .join(', then ')}`,
    );
  else parts.push('"Next heading" from the top finds no heading');
  parts.push(
    jumps.main
      ? `"next main landmark" lands on "${clip(jumps.main.phrase)}"`
      : '"next main landmark" finds none',
  );
  return `${parts.join(', and ')}: neither gets past the menu.`;
}

/** The question for a block whose only headings after its start are in its menu. Pure. */
export function menuHeadingFinding(
  ctx: { url: string; state: string; viewport: { name: string } },
  input: {
    block: BlockView;
    container: string;
    facts: BlockHeadingFacts;
    jumps: NavigationJumps | null;
    focusPath: FocusStop[];
  },
): Finding {
  const { block, facts, jumps } = input;
  const count = block.stops.length;
  const named = facts.menuHeadings.length
    ? ` (${quoteList(facts.menuHeadings)}${facts.menuHeadings.length > LISTED_HEADINGS ? ' and more' : ''})`
    : '';
  const rule = keyboardRules.find((r) => r.id === BYPASS_NAVIGATION_RULE);
  return createFinding({
    ruleId: BYPASS_NAVIGATION_RULE,
    wcag: ['2.4.1'],
    tier: 'needs-review',
    confidence: BYPASS_NAVIGATION_CONFIDENCE,
    engine: RUNNER_ENGINE,
    page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    target: { selector: input.container },
    message: `Keyboard users press Tab ${count} times to get past this navigation, and the only headings after its start are inside the menu itself${named}. Heading navigation lands in the menu, not in the content, and the page has no skip link and no main landmark after the menu. ${jumpsSentence(jumps)}`,
    ...(rule?.fix ? { fix: rule.fix } : {}),
    question:
      'The only headings after the start of this navigation block are inside the menu, so jumping by heading lands in the menu. Can keyboard and screen reader users skip this repeated block some other way?',
    evidence: {
      ...(input.focusPath.length ? { focusPath: input.focusPath } : {}),
      data: {
        leadingNavStops: count,
        menuHeadings: facts.menuHeadings.slice(0, 10).map(clip),
        headingsPastBlock: 0,
        hasMainLandmarkAfterBlock: false,
        screenReader: jumps
          ? {
              headings: jumps.headings.map(jumpEvidence),
              main: jumps.main ? jumpEvidence(jumps.main) : null,
            }
          : null,
      },
    },
  });
}

/** The browser half, injectable for tests. Every call works on `ctx.page`. */
export interface BypassNavigationDeps {
  /** Read-only, on the loaded page: enough links and a heading to be worth a fresh load. */
  precheck(ctx: PageContext): Promise<boolean>;
  /** Walks the Tab order from the top and reads the leading block (engine-keyboard). */
  readBlock(
    ctx: PageContext,
    maxStops: number,
  ): Promise<{ block: LeadingBlockView; focusPath: FocusStop[] }>;
  /** "Next heading" and "next main landmark" from the top (engine-at); null when it can't run. */
  jumps(ctx: PageContext, headingPresses: number): Promise<NavigationJumps | null>;
  /** Where the landings and the page's headings sit next to the block. */
  facts(
    ctx: PageContext,
    block: LeadingBlockView,
    landings: readonly { selector: string; command: NavigationJump['command'] }[],
  ): Promise<BlockHeadingFacts>;
  /** The document element's shared selector (`html`), for the page-level pass. */
  documentSelector(ctx: PageContext): Promise<string>;
}

/** True for the default state at the scan's first viewport. Pure. */
export function firstDefaultView(
  ctx: Pick<PageContext, 'state' | 'stateMeta' | 'viewport' | 'config'>,
): boolean {
  const first = ctx.config.viewports[0];
  // A recorded flow's step is that page's own state (ADR 0035, Amendment 2).
  return isOwnPageState(ctx) && (!first || first.name === ctx.viewport.name);
}

/**
 * The step (see the top of this file). Runs on a fresh load of the page's default state at the
 * first viewport, when the page has enough links and a heading (`precheck`). Records at most one
 * pass and returns at most one question.
 */
export function createBypassNavigationCheck(deps: BypassNavigationDeps): CrossEngineStep {
  return {
    name: RUNNER_ENGINE,
    mutatesPage: true,
    // It presses Tab and moves a virtual screen reader, never activates anything, and never resets
    // the page, so it runs on a replay of a flow step as it does on a fresh load (Amendment 2).
    runsOnFlowSteps: true,
    flowName: 'bypass-navigation',
    ruleIds: [BYPASS_NAVIGATION_RULE],
    async worthRunning(ctx) {
      return firstDefaultView(ctx) && deps.precheck(ctx);
    },
    async run(ctx) {
      if (!firstDefaultView(ctx)) return [];
      const { block, focusPath } = await deps.readBlock(ctx, BYPASS_WALK_STOPS);
      if (!needsNavigationCheck(block) || !block.container) return [];
      const jumps = await deps.jumps(ctx, HEADING_PRESSES).catch((err: unknown) => {
        ctx.log.debug('virtual screen reader navigation failed', { error: String(err) });
        return null;
      });
      const asked = [...(jumps?.headings ?? []), ...(jumps?.main ? [jumps.main] : [])].flatMap(
        (j) => (j.selector ? [{ selector: j.selector, command: j.command }] : []),
      );
      const facts = await deps.facts(ctx, block, asked);
      const verdict = bypassNavigationVerdict({ block, jumps, facts });
      if (verdict.kind === 'pass') {
        ctx.recordPass?.({
          ruleId: BYPASS_NAVIGATION_RULE,
          wcag: ['2.4.1'],
          selector: await deps.documentSelector(ctx),
          evidence: { data: navigationPassData(verdict, block) },
        });
        return [];
      }
      if (verdict.kind === 'ask')
        return [
          menuHeadingFinding(ctx, { block, container: block.container, facts, jumps, focusPath }),
        ];
      return [];
    },
  };
}

/** The step runs when the scan has both halves: the keyboard and at engines. */
export function bypassNavigationCheckEnabled(engines: readonly Pick<Engine, 'name'>[]): boolean {
  return (
    engines.some((e) => e.name === KEYBOARD_ENGINE) && engines.some((e) => e.name === AT_ENGINE)
  );
}
