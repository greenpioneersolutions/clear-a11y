import type { Engine, Logger } from '@clear-a11y/browser';
import type { Finding, PassRecord, ResolvedFinding } from '@clear-a11y/core';
import { ENGINE_NAME as VISUAL_ENGINE } from '@clear-a11y/engine-visual';
import { z } from 'zod';
import { RUNNER_ENGINE } from './page-titles.js';
import { REFLOW_CONTENT_LOST, REFLOW_LAYOUT } from './tab-walk-zoom.js';

/**
 * Menus opened at 320 CSS px to look for lost content (#197 item 2, F102). engine-visual's
 * `visual/reflow-content-lost` lists the links, buttons and fields the page shows at full width
 * that disappear at 320 CSS px. It opens only toggles that are new at that width and say they
 * toggle (`aria-expanded="false"`, `popovertarget`, `commandfor`, a closed `<details>`), so a
 * menu button the page shows at every width, or one that opens on a real click only, is never
 * opened and the question stays. engine-states finds and replays menus, dialogs and disclosures
 * by clicking what reveals content; engines never import each other, so the runner joins them.
 *
 * For each `needs-review` `visual/reflow-content-lost` finding, after the page's engines ran, the
 * runner loads the page fresh at 320 × 256 CSS px, discovers its states there with engine-states
 * (no forms submitted), and replays up to `MAX_MENU_STATES` menus, dialogs, disclosures and
 * popovers, each on its own fresh load, checking which of the finding's missing items each one
 * shows (the element itself, a link to the same address, or an item with the same name):
 *
 * - **Every listed item comes back** in the opened states, and the list is complete: the content
 *   is reachable at 320 px, so the question is dropped and listed in `ScanResult.resolved` with a
 *   runner pass record (`mechanism: 'menu-replay'`).
 * - **Items are still missing, and a menu was opened** (a state engine-states classed as a menu,
 *   or a dialog, disclosure or popover whose trigger is named like one, "Menu", "Navigation",
 *   "More"): the menu people get at 320 px doesn't lead to them, so the finding becomes `likely`.
 *   The finding keeps engine-visual as its engine; the runner changes its tier, as the
 *   repeated-block pass does (ADR 0003 Amendment 3).
 * - Otherwise (no state opened at 320 px, only states that aren't menus, the time ran out, or the
 *   list was cut at `LISTED_MAX`), the finding stays as it is.
 *
 * `violation` and `likely` findings are never changed.
 */

/** The rule this pass settles or raises (engine-visual's F102 check). */
export const REFLOW_MENU_RULE = REFLOW_CONTENT_LOST;
/** Items engine-visual lists in a finding (its `MAX_LISTED`): a list this long may be cut. */
export const LISTED_MAX = 20;
/** Menus, dialogs, disclosures and popovers replayed per page view. */
export const MAX_MENU_STATES = 4;
/** States engine-states may record at 320 px for this pass. */
export const MAX_DISCOVERED_STATES = 8;
/** Longest the pass may take on one page view, in ms, whatever `timeoutMs` is. */
export const REFLOW_MENU_MAX_MS = 30_000;
/** Confidence of a raised finding. */
export const RAISED_CONFIDENCE = 0.75;
/** State kinds that can hold a page's menu. */
export const MENU_STATE_KINDS: ReadonlySet<string> = new Set([
  'menu',
  'dialog',
  'disclosure',
  'popover',
]);
/** A trigger named like a menu button. No nested or overlapping quantifiers (CodeQL). */
const MENU_NAME = /\b(?:menu|navigation|nav|more|browse|categories|sections)\b|[☰≡]/i;
/** Characters of a trigger name read; longer names are cut before the test. */
const MAX_NAME_CHARS = 200;
/** Item names listed in a message. */
const LISTED_NAMES = 3;

/** One link, button or field engine-visual lists as gone at 320 px (`evidence.data.missing`). */
export interface MissingItem {
  selector: string;
  kind: 'link' | 'button' | 'control';
  /** The name as people read it (engine-visual's label, at most 80 characters). */
  name: string;
  /** Absolute link target; links only. */
  href?: string;
}

const MissingItemSchema = z.object({
  selector: z.string().min(1),
  kind: z.enum(['link', 'button', 'control']),
  name: z.string().default(''),
  href: z.string().optional(),
});

/** The missing items a finding lists, skipping malformed entries. Pure. */
export function missingItems(finding: Finding): MissingItem[] {
  const raw = finding.evidence.data?.['missing'];
  if (!Array.isArray(raw)) return [];
  const out: MissingItem[] = [];
  for (const entry of raw) {
    const parsed = MissingItemSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { href, ...rest } = parsed.data;
    out.push(href ? { ...rest, href } : rest);
  }
  return out;
}

/** True for the findings this pass looks at: visual's F102 questions with items listed. Pure. */
export function isReflowMenuCandidate(finding: Finding): boolean {
  return (
    finding.ruleId === REFLOW_MENU_RULE &&
    finding.tier === 'needs-review' &&
    finding.page.state === 'default' &&
    missingItems(finding).length > 0
  );
}

/** A state engine-states found at 320 px, as this pass sees it. */
export interface MenuStateView {
  id: string;
  /** engine-states' kind: menu, dialog, disclosure, popover... */
  kind: string;
  /** Human description, e.g. `Menu opened by click on "Menu"`. */
  label: string;
}

/** What replaying one state at 320 px showed. */
export interface MenuReplay {
  state: string;
  label: string;
  /** The trigger's name, read before it was pressed. */
  triggerName: string;
  kind: string;
  /** The state opened and verified. */
  opened: boolean;
  /** Selectors of the missing items it shows (by element, link target or name). */
  shown: string[];
}

/** True when the state is worth replaying for lost content: it can hold a menu. Pure. */
export const isMenuKind = (kind: string): boolean => MENU_STATE_KINDS.has(kind);

/**
 * True when a replayed state is a menu people would open to find navigation: engine-states classed
 * it as a menu, or it is a dialog, disclosure or popover whose trigger is named like a menu
 * button. Pure.
 */
export function isMenuLike(replay: Pick<MenuReplay, 'kind' | 'triggerName'>): boolean {
  if (replay.kind === 'menu') return true;
  return isMenuKind(replay.kind) && MENU_NAME.test(replay.triggerName.slice(0, MAX_NAME_CHARS));
}

export type MenuVerdict =
  /** Every missing item showed in an opened state. */
  | { kind: 'reachable'; via: string[] }
  /** A menu opened and these items still don't show. */
  | { kind: 'still-missing'; missing: MissingItem[]; opened: string[] };

/**
 * What the replays say about one finding's missing items (pure). `undefined` keeps the finding as
 * it is: nothing opened, the list may be cut (`LISTED_MAX` items), no opened state is a menu, or
 * items are still missing but not every state found was replayed (`complete` false).
 */
export function menuVerdict(
  missing: readonly MissingItem[],
  replays: readonly MenuReplay[],
  complete = true,
): MenuVerdict | undefined {
  const opened = replays.filter((r) => r.opened);
  if (!opened.length || !missing.length) return undefined;
  const back = new Set(opened.flatMap((r) => r.shown));
  const still = missing.filter((m) => !back.has(m.selector));
  if (!still.length) {
    // A list as long as engine-visual's cap may leave items out that nothing showed.
    if (missing.length >= LISTED_MAX) return undefined;
    return { kind: 'reachable', via: opened.filter((r) => r.shown.length).map((r) => r.label) };
  }
  const menus = opened.filter(isMenuLike);
  if (!menus.length || !complete) return undefined;
  return { kind: 'still-missing', missing: still, opened: menus.map((r) => r.label) };
}

const quoted = (s: string) => `"${s.replace(/\s+/g, ' ').trim()}"`;

const listNames = (items: readonly MissingItem[]) => {
  const names = items.map((i) => quoted(i.name || i.selector));
  const shown = names.slice(0, LISTED_NAMES).join(', ');
  return names.length > LISTED_NAMES ? `${shown} and ${names.length - LISTED_NAMES} more` : shown;
};

const LAYOUT = `${REFLOW_LAYOUT.width}x${REFLOW_LAYOUT.height}`;

/** A question raised to `likely`: the menu at 320 px doesn't show these items. Pure. */
export function raiseStillMissing(
  finding: Finding,
  verdict: Extract<MenuVerdict, { kind: 'still-missing' }>,
): Finding {
  const { question: _question, ...rest } = finding;
  const n = verdict.missing.length;
  return {
    ...rest,
    tier: 'likely',
    confidence: Math.max(finding.confidence, RAISED_CONFIDENCE),
    message: `${finding.message} The menu people get at ${REFLOW_LAYOUT.width} CSS px was opened too (${verdict.opened.join('; ')}), and ${listNames(verdict.missing)} ${n === 1 ? "isn't" : "aren't"} in it.`,
    evidence: {
      ...finding.evidence,
      data: {
        ...finding.evidence.data,
        menuReplay: {
          layout: LAYOUT,
          opened: verdict.opened,
          stillMissing: verdict.missing.map((m) => m.selector),
        },
      },
    },
  };
}

/** The record that settles a question whose items all show in a menu at 320 px. Pure. */
export function menuReplayRecord(
  finding: Finding,
  verdict: Extract<MenuVerdict, { kind: 'reachable' }>,
  missing: readonly MissingItem[],
): PassRecord {
  return {
    ruleId: REFLOW_MENU_RULE,
    wcag: ['1.4.10'],
    engine: RUNNER_ENGINE,
    page: finding.page,
    selector: finding.target.selector,
    evidence: {
      data: {
        mechanism: 'menu-replay',
        layout: LAYOUT,
        opened: verdict.via,
        items: missing.map((m) => m.selector),
      },
    },
  };
}

/** The replays of one page view, and whether every state found was replayed. */
export interface PageReplays {
  replays: MenuReplay[];
  complete: boolean;
}

/**
 * Applies the replays to the findings (pure): each candidate whose items all came back is dropped
 * and returned as resolved; one whose items a menu still doesn't show becomes `likely`. Every
 * other finding passes through unchanged, in order. `replaysFor` returns the replays of the
 * finding's page view, or undefined when none ran.
 */
export function applyMenuReplays(
  findings: readonly Finding[],
  replaysFor: (f: Finding) => PageReplays | undefined,
): { findings: Finding[]; resolved: ResolvedFinding[] } {
  const kept: Finding[] = [];
  const resolved: ResolvedFinding[] = [];
  for (const f of findings) {
    const page = isReflowMenuCandidate(f) ? replaysFor(f) : undefined;
    const missing = page ? missingItems(f) : [];
    const verdict = page ? menuVerdict(missing, page.replays, page.complete) : undefined;
    if (!verdict) kept.push(f);
    else if (verdict.kind === 'reachable')
      resolved.push({ finding: f, resolvedBy: menuReplayRecord(f, verdict, missing) });
    else kept.push(raiseStillMissing(f, verdict));
  }
  return { findings: kept, resolved };
}

/** The browser half, injectable for tests. */
export interface ReflowMenuDeps {
  /**
   * Loads `url` fresh at 320 × 256 CSS px (named after `viewport`) and discovers its states with
   * engine-states, within `budgetMs`. Only states of `MENU_STATE_KINDS` are returned.
   */
  discover(url: string, viewport: string, budgetMs: number): Promise<MenuStateView[]>;
  /**
   * Replays one discovered state on a fresh load at 320 × 256 and returns the trigger's name,
   * whether the state opened, and which of `missing` it shows.
   */
  replay(
    url: string,
    viewport: string,
    state: MenuStateView,
    missing: readonly MissingItem[],
  ): Promise<MenuReplay>;
}

/** The pass's time budget on one page view: half of `timeoutMs`, at most `REFLOW_MENU_MAX_MS`. Pure. */
export const reflowMenuBudgetMs = (timeoutMs: number): number =>
  Math.min(REFLOW_MENU_MAX_MS, Math.floor(timeoutMs * 0.5));

const viewKey = (f: Finding) => `${f.page.url}\n${f.page.viewport}`;

/** Every missing item of the page view's candidates, once per selector. Pure. */
export function pageMissing(findings: readonly Finding[]): MissingItem[] {
  const out = new Map<string, MissingItem>();
  for (const f of findings)
    for (const m of missingItems(f)) if (!out.has(m.selector)) out.set(m.selector, m);
  return [...out.values()];
}

/**
 * The menu pass over one page's findings (see the top of this file). Runs only for page views with
 * a candidate finding; discovery and replays share one budget per page view
 * (`reflowMenuBudgetMs`). A page view whose discovery or replays fail keeps its findings.
 */
export async function reflowMenuPass(
  findings: readonly Finding[],
  deps: ReflowMenuDeps,
  options: { timeoutMs: number; log?: Logger },
): Promise<{ findings: Finding[]; resolved: ResolvedFinding[] }> {
  const byView = new Map<string, Finding[]>();
  for (const f of findings) {
    if (!isReflowMenuCandidate(f)) continue;
    byView.set(viewKey(f), [...(byView.get(viewKey(f)) ?? []), f]);
  }
  if (!byView.size) return { findings: [...findings], resolved: [] };
  const replays = new Map<string, PageReplays>();
  for (const [key, list] of byView) {
    const first = list[0];
    if (!first) continue;
    const { url, viewport } = first.page;
    const budget = reflowMenuBudgetMs(options.timeoutMs);
    const deadline = Date.now() + budget;
    try {
      // Discovery gets at most half the budget, so replays have time left.
      const found = (await deps.discover(url, viewport, Math.floor(budget / 2))).filter((s) =>
        isMenuKind(s.kind),
      );
      const states = found.slice(0, MAX_MENU_STATES);
      if (!states.length) continue;
      const missing = pageMissing(list);
      const done: MenuReplay[] = [];
      for (const state of states) {
        if (Date.now() > deadline) break;
        done.push(await deps.replay(url, viewport, state, missing));
      }
      // Replays cut short by the deadline or the cap can't say an item is missing from every menu.
      replays.set(key, { replays: done, complete: done.length === found.length });
    } catch (err) {
      options.log?.warn('reflow menu pass failed', {
        url,
        viewport,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return applyMenuReplays(findings, (f) => replays.get(viewKey(f)));
}

/**
 * The pass runs when the scan has both halves: engine-visual (which reports the lost content) and
 * state discovery (engine-states, `config.engines.states`).
 */
export function reflowMenuCheckEnabled(
  engines: readonly Engine[],
  statesEnabled: boolean,
): boolean {
  return statesEnabled && engines.some((e) => e.name === VISUAL_ENGINE);
}
