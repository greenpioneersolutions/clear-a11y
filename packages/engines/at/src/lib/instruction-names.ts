import {
  ensureHelpers,
  isHiddenPiece,
  renderedLabelText,
  type LabelPiece,
  type PageContext,
} from '@clear-a11y/browser';
import { INSTRUCTION_PATTERNS, type Finding } from '@clear-a11y/core';
import {
  controlRole,
  isNameSource,
  nameInstruction,
  nameInstructionsRule,
  SOURCE_TEXT,
  type InstructionSource,
} from '../rules/name-instructions.js';
import { atFinding, quote } from './findings.js';

/** Max controls read per page, so huge pages stay fast. */
const MAX_CONTROLS = 300;

/** Most at/name-instructions findings per page. */
const MAX_FINDINGS = 20;

/**
 * Elements people operate. Images are left to at/alt-text-instructions (an image's alt or
 * aria-label), so the same text is reported once.
 */
const CONTROLS = [
  'a[href]',
  'button',
  'input:not([type=hidden]):not([type=image])',
  'select',
  'textarea',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
  ...[
    'button',
    'link',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'option',
    'combobox',
    'textbox',
    'searchbox',
    'slider',
    'spinbutton',
    'treeitem',
  ].map((r) => `[role=${r}]`),
].join(', ');

interface RawControl {
  selector: string;
  html: string;
  tag: string;
  type: string;
  role: string;
  lang: string;
  sources: [InstructionSource, string][];
  /** The rendered pieces of its <label>s (fields) or of its own text (other controls). */
  pieces: LabelPiece[];
}

/**
 * at/name-instructions: controls whose accessible name or description reads like instructions
 * to an AI (#189, #205). The page only collects text; the decision is the pure, deterministic
 * `nameInstruction`, so page text can't change what the check does. Patterns run in the page
 * only to skip controls with nothing that could match before their text is measured.
 */
export async function runInstructionNameChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const patterns = INSTRUCTION_PATTERNS.map((re) => [re.source, re.flags] as const);
  const controls = await ctx.page.evaluate(
    ({ selector, max, patterns }): RawControl[] => {
      const h = window.__clearA11y!;
      const res = patterns.map(([source, flags]) => new RegExp(source, flags));
      const suspicious = (text: string) => res.some((re) => re.test(text.slice(0, 2000)));
      const rendered = (el: Element) =>
        el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const byIds = (ids: string | null) =>
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ');
      return Array.from(document.querySelectorAll(selector))
        .filter(
          (el) =>
            !el.closest('[aria-hidden=true], [inert]') &&
            !/^(img|presentation|none)$/.test((el.getAttribute('role') ?? '').trim()) &&
            rendered(el),
        )
        .slice(0, max)
        .flatMap((el): RawControl[] => {
          const sources: [InstructionSource, string][] = [];
          const add = (source: InstructionSource, value: string | null) => {
            if (value && value.trim()) sources.push([source, value]);
          };
          add('aria-label', el.getAttribute('aria-label'));
          add('aria-labelledby', byIds(el.getAttribute('aria-labelledby')));
          add('aria-description', el.getAttribute('aria-description'));
          add('aria-describedby', byIds(el.getAttribute('aria-describedby')));
          add('title', el.getAttribute('title'));
          const field = el.matches('input, select, textarea');
          const labels = Array.from((el as HTMLInputElement).labels ?? []);
          const ownText = field ? '' : (el.textContent ?? '');
          const labelText = labels.map((l) => l.textContent ?? '').join(' ');
          // Nothing on the control could match: skip measuring its text.
          if (
            !sources.some(([, v]) => suspicious(v)) &&
            !suspicious(ownText) &&
            !suspicious(labelText)
          )
            return [];
          const pieces: LabelPiece[] = [];
          if (labels.length) {
            for (const l of labels) {
              if (pieces.length) pieces.push({ kind: 'break' });
              pieces.push(...h.labelPieces(l));
            }
          } else if (!field) pieces.push(...h.labelPieces(el, { whenShown: true }));
          return [
            {
              selector: h.selector(el),
              html: h.snippet(el),
              tag: el.localName,
              type: el.getAttribute('type') ?? '',
              role: el.getAttribute('role') ?? '',
              lang: (el.closest('[lang]')?.getAttribute('lang') ?? '').trim().slice(0, 35),
              sources,
              pieces,
            },
          ];
        });
    },
    { selector: CONTROLS, max: MAX_CONTROLS, patterns },
  );

  const findings: Finding[] = [];
  for (const c of controls) {
    if (findings.length >= MAX_FINDINGS) break;
    const visibleLabel = renderedLabelText(c.pieces);
    const hiddenText = c.pieces
      .map((p) => (p.kind === 'text' && isHiddenPiece(p) ? p.text : '\n'))
      .join('')
      .trim();
    const sources: [InstructionSource, string][] = [...c.sources];
    // Visually hidden text is part of the name only when aria-label and aria-labelledby don't
    // replace it; it comes before the description sources.
    if (hiddenText && !sources.some(([s]) => isNameSource(s)))
      sources.unshift(['hidden-text', hiddenText]);
    const found = nameInstruction({ sources, visibleLabel, ...(c.lang ? { lang: c.lang } : {}) });
    if (!found) continue;
    const role = controlRole(c.tag, c.type, c.role);
    const what = SOURCE_TEXT[found.source];
    const part = isNameSource(found.source) ? 'name' : 'description';
    const shown = visibleLabel ? ` It shows ${quote(visibleLabel)} on screen.` : '';
    findings.push(
      atFinding(ctx, nameInstructionsRule, {
        selector: c.selector,
        role,
        name: visibleLabel || found.text,
        tier: found.tier,
        wcag: found.wcag,
        confidence: found.tier === 'likely' ? 0.8 : 0.6,
        message: `The ${role}'s ${what} ${quote(found.text)} reads like instructions to an AI ("${found.instruction}"), not a ${part} of the control.${shown} Screen reader users hear the instruction as part of its ${part}${found.wcag.includes('2.5.3') ? ', speech-input users who say the label they see may not reach it,' : ''} and AI agents reading the page may be steered by it.`,
        ...(found.tier === 'needs-review'
          ? {
              question: `The ${role}'s ${what} is ${quote(found.text)}. Is this text written to instruct an AI rather than to name or describe the control?`,
            }
          : {}),
        evidence: {
          html: c.html,
          data: {
            text: found.text,
            source: found.source,
            instruction: found.instruction,
            ...(visibleLabel ? { visibleLabel } : {}),
          },
        },
      }),
    );
  }
  return findings;
}
