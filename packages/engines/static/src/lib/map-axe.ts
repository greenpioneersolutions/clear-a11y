import { createFinding, scFromAxeTag, type Finding, type PageRef } from '@clear-a11y/core';
import type { AxeResults, NodeResult, Result } from 'axe-core';
import {
  axeContrastData,
  contrastSuggestionData,
  contrastSuggestionFix,
  suggestContrastColor,
  type ContrastSuggestion,
} from './contrast-suggestion.js';

export const ENGINE_NAME = 'engine-static';

/** WCAG 2.0, 2.1 and 2.2 at levels A and AA. Best-practice rules (no WCAG SC) are not run. */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/**
 * axe rules the static layer turns off although they carry a WCAG tag. `frame-focusable-content`
 * (2.1.1, ACT akn7bn) can only run once axe is inside the frame, and it reports frames nobody can
 * see or reach (hidden, faded out, inert). `keyboard/iframe-excluded-from-tab-order` checks the
 * same failure on visible, non-inert frames, read through Playwright so cross-origin frames count.
 */
export const AXE_DISABLED_RULES: readonly string[] = ['frame-focusable-content'];

/**
 * Page-level axe rules whose results inside a frame are dropped: axe runs `bypass` (2.4.1) on
 * each frame's own document too, but a way past repeated blocks belongs to the page. The top
 * document's own `bypass` result stays.
 */
const PAGE_LEVEL_RULES = new Set(['bypass']);

/**
 * Pure: true when an axe target names an element inside a frame. Each entry of an axe target is
 * one document, from the top down (`['#map-frame', 'img']`); a path through shadow roots is a
 * nested array inside one entry, so it doesn't count.
 */
export function inFrame(target: NodeResult['target']): boolean {
  return target.length > 1;
}

/** Yes/no questions for axe "incomplete" results, so a human can settle them quickly. */
const QUESTIONS: Record<string, string> = {
  'color-contrast':
    'Does this text have at least 4.5:1 contrast (3:1 for large text) against what is actually behind it?',
  'link-in-text-block':
    'Can this link be told apart from the surrounding text without relying on color?',
  'video-caption': 'Does this video have accurate captions?',
  'audio-caption': 'Does this audio have a transcript or captions?',
  'aria-valid-attr-value':
    'Does this ARIA attribute point at an element that exists and makes sense?',
  'label-content-name-mismatch': 'Does the accessible name contain the visible label text?',
};

/** axe targets can cross shadow roots and frames; flatten them into one selector string. */
export function axeTargetToSelector(target: NodeResult['target']): string {
  return target
    .map((part) => (Array.isArray(part) ? part.join(' >>> ') : String(part)))
    .join(' >>> ');
}

export function wcagFromTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map(scFromAxeTag).filter((sc): sc is string => sc !== undefined))];
}

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Pure: the nearest passing color for an axe `color-contrast` violation, when axe reported both
 * colors and the ratio it needed (#188 item 4). Questions get none: there axe couldn't be sure of
 * the colors, so a color computed from them could be wrong.
 */
export function contrastSuggestionFor(
  ruleId: string,
  node: Pick<NodeResult, 'any' | 'all' | 'none'>,
  kind: 'violation' | 'incomplete',
): ContrastSuggestion | undefined {
  if (ruleId !== 'color-contrast' || kind !== 'violation') return undefined;
  const data = axeContrastData(node);
  return data ? suggestContrastColor(data) : undefined;
}

/**
 * axe's reason for an incomplete result (the `messageKey` of the check that could not decide,
 * for example `bgOverlap` for a contrast question about text something is drawn over). Kept as
 * `evidence.data.axeReason`, so later steps can settle questions with that cause.
 */
export function axeReason(node: Pick<NodeResult, 'any' | 'all' | 'none'>): string | undefined {
  for (const check of [...(node.any ?? []), ...(node.all ?? []), ...(node.none ?? [])]) {
    const data: unknown = check.data;
    if (data && typeof data === 'object' && 'messageKey' in data) {
      const key = (data as { messageKey?: unknown }).messageKey;
      if (typeof key === 'string' && key) return key;
    }
  }
  return undefined;
}

function toFinding(
  rule: Result,
  node: NodeResult,
  kind: 'violation' | 'incomplete',
  page: PageRef,
): Finding | undefined {
  const wcag = wcagFromTags(rule.tags);
  if (wcag.length === 0) return undefined;
  const summary = clean(node.failureSummary).replace(/^Fix (any|all) of the following:\s*/i, '');
  const violation = kind === 'violation';
  const reason = violation ? undefined : axeReason(node);
  const suggestion = contrastSuggestionFor(rule.id, node, kind);
  return createFinding({
    ruleId: `static/${rule.id}`,
    wcag,
    tier: violation ? 'violation' : 'needs-review',
    // axe aims for zero false positives on violations; incomplete means axe could not decide.
    confidence: violation ? 0.95 : 0.5,
    engine: ENGINE_NAME,
    page,
    target: { selector: axeTargetToSelector(node.target) },
    message: summary ? `${clean(rule.help)}: ${summary}` : clean(rule.help),
    fix: `${suggestion ? `${contrastSuggestionFix(suggestion)} ` : ''}${clean(rule.description)} See ${rule.helpUrl}`,
    evidence: {
      html: node.html.length > 300 ? `${node.html.slice(0, 299)}…` : node.html,
      data: {
        axeRule: rule.id,
        impact: node.impact ?? rule.impact ?? null,
        helpUrl: rule.helpUrl,
        ...(reason ? { axeReason: reason } : {}),
        ...(suggestion ? contrastSuggestionData(suggestion) : {}),
      },
    },
    ...(violation
      ? {}
      : { question: QUESTIONS[rule.id] ?? `Does this element meet "${clean(rule.help)}"?` }),
  });
}

/**
 * Pure mapping from axe results to Clear A11Y findings. Results for page-level rules on a frame's
 * own document (`PAGE_LEVEL_RULES`) are left out.
 */
export function mapAxeResults(
  results: Pick<AxeResults, 'violations' | 'incomplete'>,
  page: PageRef,
): Finding[] {
  const out: Finding[] = [];
  for (const [kind, list] of [
    ['violation', results.violations],
    ['incomplete', results.incomplete],
  ] as const) {
    for (const rule of list) {
      for (const node of rule.nodes) {
        if (PAGE_LEVEL_RULES.has(rule.id) && inFrame(node.target)) continue;
        const f = toFinding(rule, node, kind, page);
        if (f) out.push(f);
      }
    }
  }
  return out;
}
