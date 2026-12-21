import type { FocusIndicator } from '../rules/focus-not-visible.js';
import type { StopVisibility, WalkStop } from './walker.js';

/**
 * Focus style groups (#192 item 4). Most pages reuse a handful of focus styles: every link in the
 * menu, every button of one kind. Stops that share a focus style signature look the same when
 * focused, so the engine measures one or two of each style first, reports one finding per shared
 * style instead of one per element, and spends what is left of its screenshot budget on the
 * styles that failed or gave mixed results.
 */

/**
 * The group a stop belongs to: its focus style signature (`ActiveInfo.focusStyle`), the region it
 * sits in (a dark footer can hide a ring that shows in the header), whether it is a frame, and how
 * it can be looked at (a hidden stop never shares a group with one on screen). Pure.
 */
export function focusStyleKey(
  stop: Pick<WalkStop, 'focusStyle' | 'region' | 'frame' | 'tag' | 'selector'>,
  view: StopVisibility,
): string {
  // No signature (an older read): the stop is its own group.
  const style = stop.focusStyle ?? `${stop.tag}#${stop.selector}`;
  const kind = view.kind === 'hidden' ? `hidden:${view.reason}` : view.kind;
  return [style, stop.region, stop.frame ? 'frame' : '', kind].join('\u0000');
}

/** Stop indices by group key, groups and members in walk order. Pure. */
export function focusStyleGroups(
  stops: readonly { index: number; key: string }[],
): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const { index, key } of stops) {
    const list = groups.get(key);
    if (list) list.push(index);
    else groups.set(key, [index]);
  }
  return groups;
}

/** What the sampler decides for the next stop of a group. */
export type SampleDecision =
  /** Measure it. */
  | 'measure'
  /** Skip it: the stops of its style measured so far all showed a visible indicator. */
  | 'same-style'
  /** Skip it: the screenshot budget is spent. */
  | 'budget';

/** Stops left unmeasured in one page state, by why. */
export interface UnmeasuredStops {
  /** Same focus style as stops already measured with a visible indicator. */
  sameStyle: number;
  /** The screenshot budget (`keyboard.focusVisibleMaxStops`) ran out. */
  budget: number;
}

/**
 * Decides, stop by stop in walk order, which stops get the two-screenshot measurement. Pure state
 * machine, no I/O.
 *
 * - The first `perStyle` stops of each group are measured while the budget lasts.
 * - After that, a group whose measured stops all showed a visible indicator is skipped: the rest
 *   of that style looks the same.
 * - A group with a failing or mixed result keeps being measured, but only while more than
 *   `reserve` measurements are left, so styles first seen later in the walk (a footer) still get
 *   theirs.
 */
export class FocusStyleSampler {
  private readonly groups = new Map<string, { measured: number; visible: number }>();
  private measured = 0;
  private readonly skipped: UnmeasuredStops = { sameStyle: 0, budget: 0 };
  private readonly reserve: number;

  constructor(
    private readonly budget: number,
    private readonly perStyle = 2,
  ) {
    this.reserve = Math.min(20, Math.floor(budget / 5));
  }

  /** The decision for the next stop with this group key. Counts skipped stops. */
  decide(key: string): SampleDecision {
    const g = this.groups.get(key) ?? { measured: 0, visible: 0 };
    let decision: SampleDecision;
    if (this.measured >= this.budget) decision = 'budget';
    else if (g.measured < this.perStyle) decision = 'measure';
    else if (g.visible === g.measured) decision = 'same-style';
    else decision = this.measured < this.budget - this.reserve ? 'measure' : 'budget';
    if (decision === 'same-style') this.skipped.sameStyle++;
    if (decision === 'budget') this.skipped.budget++;
    return decision;
  }

  /**
   * Records a measurement of a stop with this key. `null` means it couldn't be measured (too
   * small, a focus guard, or focus moved): it uses no budget.
   */
  record(key: string, indicator: FocusIndicator | null): void {
    if (indicator === null) return;
    const g = this.groups.get(key) ?? { measured: 0, visible: 0 };
    g.measured++;
    if (indicator === 'visible') g.visible++;
    this.groups.set(key, g);
    this.measured++;
  }

  /** Measurements so far. */
  get count(): number {
    return this.measured;
  }

  unmeasured(): UnmeasuredStops {
    return { ...this.skipped };
  }
}

/** One CSS rule that styles the focused element's outline, border or box shadow. */
export interface FocusStyleRule {
  /** The selector that matched (the first matching one of a selector list). */
  selector: string;
  /** Its outline, box-shadow and border declarations, as written: `outline: none`. */
  declarations: string;
  /** Stylesheet URL (the page's own URL for a `<style>` element) and 1-based line, when known. */
  source?: { url: string; line: number };
  /** It sets the outline to nothing: `outline: none`, `outline: 0`, `outline-style: none`... */
  removesOutline: boolean;
  /** Its selector names a focus state (`:focus`, `:focus-visible`, `:focus-within`). */
  focusRule: boolean;
}

/** The parts of a CDP `CSS.RuleMatch` this reads. */
export interface CdpRuleMatch {
  rule: {
    styleSheetId?: string;
    origin: string;
    selectorList: {
      selectors: { text: string; range?: { startLine: number } }[];
      text: string;
    };
    style: {
      cssProperties: {
        name: string;
        value: string;
        disabled?: boolean;
        range?: { startLine: number };
      }[];
      range?: { startLine: number };
    };
  };
  matchingSelectors: number[];
}

/** The parts of a CDP `CSS.CSSStyleSheetHeader` this reads. */
export interface CdpSheetHeader {
  sourceURL: string;
  startLine: number;
}

/** Most rules kept per element. */
export const MAX_STYLE_RULES = 6;
const MAX_TEXT = 200;

/** Properties that draw (or remove) a focus indicator. */
const INDICATOR_PROPERTY = /^(outline|box-shadow|border)/;

const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s);

/** True when an outline declaration leaves no outline. */
export function removesOutline(name: string, value: string): boolean {
  // No truncation: cutting the value could turn `000…0!` into a zero. Both checks are linear.
  const v = value.trim().toLowerCase();
  if (name === 'outline') {
    const parts = v.split(/\s+/);
    return parts.includes('none') || parts.includes('hidden') || parts.every(isZero);
  }
  if (name === 'outline-style') return v === 'none' || v === 'hidden';
  if (name === 'outline-width') return isZero(v);
  if (name === 'outline-color') return v === 'transparent';
  return false;
}

function isZero(v: string): boolean {
  // `0`, `0px`, `0em`, `0.0rem`: a number that is zero, then letters only.
  let i = 0;
  while (i < v.length && (v[i] === '0' || v[i] === '.')) i++;
  if (i === 0) return false;
  for (; i < v.length; i++) {
    const c = v[i] as string;
    if (c < 'a' || c > 'z') return false;
  }
  return true;
}

const FOCUS_PSEUDO = [':focus', ':focus-visible', ':focus-within'];

/**
 * Picks the author rules that style the focused element's outline, border or box shadow from a
 * CDP `CSS.getMatchedStylesForNode` answer, with their stylesheet and line. Keeps the rules that
 * name a focus state or remove the outline, last (winning) ones first, at most `MAX_STYLE_RULES`.
 * User-agent and injected rules are left out. Pure.
 */
export function pickFocusStyleRules(
  matched: readonly CdpRuleMatch[],
  sheets: ReadonlyMap<string, CdpSheetHeader>,
): FocusStyleRule[] {
  const out: FocusStyleRule[] = [];
  for (let i = matched.length - 1; i >= 0 && out.length < MAX_STYLE_RULES; i--) {
    const { rule, matchingSelectors } = matched[i] as CdpRuleMatch;
    if (rule.origin !== 'regular') continue;
    const decls = rule.style.cssProperties.filter(
      (p) => p.range !== undefined && !p.disabled && INDICATOR_PROPERTY.test(p.name),
    );
    if (decls.length === 0) continue;
    const picked = rule.selectorList.selectors[matchingSelectors[0] ?? 0];
    const selector = picked?.text ?? rule.selectorList.text;
    const focusRule = FOCUS_PSEUDO.some((p) => selector.includes(p));
    const removes = decls.some((d) => removesOutline(d.name, d.value));
    if (!focusRule && !removes) continue;
    const header = rule.styleSheetId ? sheets.get(rule.styleSheetId) : undefined;
    const startLine = picked?.range?.startLine ?? rule.style.range?.startLine;
    out.push({
      selector: clip(selector),
      declarations: clip(decls.map((d) => `${d.name}: ${d.value}`).join('; ')),
      ...(header?.sourceURL && startLine !== undefined
        ? { source: { url: header.sourceURL, line: header.startLine + startLine + 1 } }
        : {}),
      removesOutline: removes,
      focusRule,
    });
  }
  return out;
}

/** The file name of a stylesheet URL, for a message (`app.css`), or the URL when it has none. */
export function sheetName(url: string): string {
  const end = Math.min(...['?', '#'].map((c) => url.indexOf(c)).filter((i) => i >= 0), url.length);
  const path = url.slice(0, end);
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name || path;
}

/**
 * The sentence naming the rule that removes the outline, for the finding's message, or ''. Only a
 * rule that removes the outline with no other indicator declared after it in the cascade counts.
 */
export function outlineRemovedBy(rules: readonly FocusStyleRule[]): string {
  // `rules` is last-first: the first rule that removes the outline wins over later ones only when
  // no rule before it (higher in the cascade) draws an indicator.
  for (const r of rules) {
    if (r.removesOutline) {
      const where = r.source ? ` (${sheetName(r.source.url)}, line ${r.source.line})` : '';
      return `The outline is removed by \`${r.selector} { ${r.declarations} }\`${where}.`;
    }
    if (r.focusRule) return '';
  }
  return '';
}
