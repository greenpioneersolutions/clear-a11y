import {
  hasUnspacedScript,
  isHiddenPiece,
  isIconPiece,
  nameHasLabel,
  renderedLabelText,
  type LabelPiece,
} from '@clear-a11y/browser/page-helpers';
import type { Finding } from '@clear-a11y/core';

const RULE_ID = 'static/label-content-name-mismatch';

const QUESTION =
  'Is the text inside this control drawn as an icon by an icon font? If so it is not a visible label, and the name need not contain it. If it shows as words, does the accessible name contain them?';

/** The name an author gave a control (aria-labelledby text, else aria-label) and its `lang`. */
export interface LabelContext {
  name: string;
  lang: string;
}

/**
 * Refines axe-core's `label-content-name-mismatch` with the text the page actually draws (axe
 * reads the DOM text). `pieces` is the control's rendered text (`labelPieces`). When it could not
 * be read, or holds no text, axe's result is kept as it is.
 *
 * - Nothing speakable is left once clipped text and icon-font words are set aside (an icon-font
 *   ligature such as "search" in Material Icons, or a single letter such as "X" used as a symbol; a
 *   lone digit is still a label):
 *   the control has no visible text label, so Understanding 2.5.3 does not apply. Dropped.
 * - Some of the text is drawn in an icon font: axe compared the name with the icon's word, so the
 *   result is not certain. Lowered to `needs-review` with a question.
 * - The label is in a script written without spaces (Thai, Japanese, Chinese...) and its words
 *   are in the author's name, split with `Intl.Segmenter` in the control's language
 *   (`nameHasLabel`, the matcher engine-at and engine-voice use): axe splits words on spaces, so
 *   "ค้นหา" is not found in "ค้นหาสินค้า" though it is that name's first word. Dropped.
 * - Otherwise axe's result stands.
 */
export function refineLabelMismatch(
  finding: Finding,
  pieces: readonly LabelPiece[] | undefined,
  context?: LabelContext | null,
): Finding | undefined {
  if (finding.ruleId !== RULE_ID || !pieces) return finding;
  // No text read (it may live in a shadow root the reader doesn't walk): keep axe's result.
  if (!pieces.some((p) => p.kind === 'text' && p.text.trim())) return finding;
  const rendered = renderedLabelText(pieces);
  if (
    context?.name.trim() &&
    hasUnspacedScript(rendered) &&
    nameHasLabel(context.name, rendered, context.lang || undefined)
  )
    return undefined;
  const label = rendered.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  // Digits are said aloud ("click 1"), so a lone digit stays a label (ACT 2ee8b8, Failed Example 15).
  if (label.length < 2 && !/\p{N}/u.test(label)) return undefined;
  const icon = pieces.some((p) => !isHiddenPiece(p) && isIconPiece(p));
  if (!icon || finding.tier === 'needs-review') return finding;
  return {
    ...finding,
    tier: 'needs-review',
    confidence: 0.5,
    question: QUESTION,
    evidence: {
      ...finding.evidence,
      data: { ...finding.evidence.data, iconFont: true },
    },
  };
}

/**
 * Runs in the page: the rendered label pieces of each selector's element, or null when the
 * selector doesn't name exactly one element. Self-contained (serialized into the page); needs the
 * page helpers.
 */
export function collectLabelPieces(selectors: readonly string[]): Array<LabelPiece[] | null> {
  const h = window.__clearA11y;
  return selectors.map((sel) => {
    if (!h) return null;
    const el = h.query(sel);
    return el ? h.labelPieces(el, { whenShown: true }) : null;
  });
}

/**
 * Runs in the page: the name the author gave each selector's element (the text of its
 * `aria-labelledby` targets, else its `aria-label`) and its nearest `lang`, or null when the
 * selector doesn't name exactly one element. Self-contained; needs the page helpers.
 */
export function collectLabelContexts(selectors: readonly string[]): Array<LabelContext | null> {
  const h = window.__clearA11y;
  return selectors.map((sel) => {
    const el = h ? h.query(sel) : null;
    if (!el) return null;
    const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    const byIds = ids
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    return {
      name: (byIds || el.getAttribute('aria-label') || '').slice(0, 2000),
      lang: (el.closest('[lang]')?.getAttribute('lang') ?? '').trim().slice(0, 35),
    };
  });
}

/**
 * Applies `refineLabelMismatch` to each finding, given the pieces (and, when read, the authored
 * name and language) read for its selector.
 */
export function refineLabelMismatches(
  findings: readonly Finding[],
  piecesBySelector: ReadonlyMap<string, LabelPiece[] | null>,
  contextBySelector?: ReadonlyMap<string, LabelContext | null>,
): Finding[] {
  const out: Finding[] = [];
  for (const f of findings) {
    const r = refineLabelMismatch(
      f,
      piecesBySelector.get(f.target.selector) ?? undefined,
      contextBySelector?.get(f.target.selector),
    );
    if (r) out.push(r);
  }
  return out;
}

/** Selectors of the label-in-name findings, the only ones that need the rendered text. */
export const labelMismatchSelectors = (findings: readonly Finding[]): string[] => [
  ...new Set(findings.filter((f) => f.ruleId === RULE_ID).map((f) => f.target.selector)),
];
