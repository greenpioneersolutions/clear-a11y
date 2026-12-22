import { createFinding, type Finding, type PageRef } from '@clear-a11y/core';
import {
  colorPairGap,
  colorWithoutBackgroundRule,
  type ColorAttributeInput,
  type ColorPairGap,
} from '../rules/color-without-background.js';
import { ENGINE_NAME } from './map-axe.js';

/** One element that sets a color with an HTML attribute, as read in the page. */
export interface ColorAttributeElement extends ColorAttributeInput {
  selector: string;
  /** The opening tag with only its color attributes, e.g. `<font color="#FFFFFF">`. */
  tag: string;
}

/**
 * Runs inside the page (Playwright `page.evaluate`, or directly in an extension). Must be
 * self-contained. Requires `window.__clearA11y`. Lists the elements of the top document that set
 * a color with an HTML attribute (`<font color>`, `<basefont color>`, `<body text>`, `bgcolor`,
 * `background`), at most 300, with what each one draws and whether it shows text.
 */
export function collectColorAttributes(): ColorAttributeElement[] {
  const MAX = 300;
  const clear = (c: string) => {
    const v = c.replace(/\s/g, '').toLowerCase();
    return v === 'transparent' || (v.startsWith('rgba(') && v.endsWith(',0)'));
  };
  const attr = (el: Element, name: string) => {
    const v = (el.getAttribute(name) ?? '').trim();
    return v ? v.slice(0, 120) : undefined;
  };
  const out: ColorAttributeElement[] = [];
  const els = document.querySelectorAll(
    'font[color], basefont[color], body[text], [bgcolor], [background]',
  );
  for (const el of Array.from(els)) {
    if (out.length >= MAX) break;
    const tag = el.tagName.toLowerCase();
    if (tag === 'img' || tag === 'input') continue;
    const cs = getComputedStyle(el);
    const drawsBackgroundColor = !clear(cs.backgroundColor);
    const drawsBackgroundImage = cs.backgroundImage !== 'none';
    const htmlText =
      tag === 'font' || tag === 'basefont'
        ? attr(el, 'color')
        : tag === 'body'
          ? attr(el, 'text')
          : undefined;
    // An attribute the browser doesn't draw (`bgcolor` on a <div>) sets nothing.
    const bg = attr(el, 'bgcolor');
    const htmlBackground = bg && drawsBackgroundColor ? bg : undefined;
    const image = attr(el, 'background');
    const htmlImage = image && drawsBackgroundImage ? image : undefined;
    if (!htmlText && !htmlBackground && !htmlImage) continue;
    const parent = el.parentElement;
    const setsTextColor =
      Boolean(htmlText) || (parent !== null && getComputedStyle(parent).color !== cs.color);
    const text = el instanceof HTMLElement ? el.innerText.trim() : '';
    const hasText = text.length > 0 && el.getClientRects().length > 0 && cs.visibility !== 'hidden';
    const shown = (
      [
        ['color', htmlText && tag !== 'body' ? htmlText : undefined],
        ['text', htmlText && tag === 'body' ? htmlText : undefined],
        ['bgcolor', bg],
        ['background', image],
      ] as const
    )
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`)
      .join('');
    out.push({
      selector: window.__clearA11y ? window.__clearA11y.selector(el) : tag,
      tag: `<${tag}${shown}>`,
      ...(htmlText ? { htmlText } : {}),
      ...(htmlBackground ? { htmlBackground } : {}),
      ...(htmlImage ? { htmlImage } : {}),
      drawsBackgroundColor,
      drawsBackgroundImage,
      setsTextColor,
      hasText,
    });
  }
  return out;
}

/** Elements listed in the evidence and the message. */
const MAX_LISTED = 5;
const MAX_IN_MESSAGE = 3;

const GAP_TEXT: Record<ColorPairGap, string> = {
  'text-without-background': 'sets a text color with no background color',
  'background-without-text': 'sets a background color with no text color',
  'image-without-background-color': 'sets a background image with no background color',
};

/**
 * Pure: at most one `static/color-without-background` question per page (`needs-review`, F24),
 * when an element with visible text gets only half of a color pair from HTML attributes (see
 * `colorPairGap`). The finding points at the first such element other than `<body>` (or at
 * `<body>` when it is the only one) and lists up to five of them in `evidence.data.elements`,
 * with the total in `evidence.data.count`.
 */
export function colorWithoutBackgroundFindings(
  elements: readonly ColorAttributeElement[],
  page: PageRef,
): Finding[] {
  const gaps = elements.flatMap((e) => {
    const gap = colorPairGap(e);
    return gap ? [{ ...e, gap }] : [];
  });
  if (!gaps.length) return [];
  const listed = [...gaps.filter((g) => !g.tag.startsWith('<body')), ...gaps].filter(
    (g, i, all) => all.indexOf(g) === i,
  );
  const first = listed[0]!;
  const described = listed
    .slice(0, MAX_IN_MESSAGE)
    .map((g) => `\`${g.tag}\` ${GAP_TEXT[g.gap]}`)
    .join('; ');
  const more = gaps.length > MAX_IN_MESSAGE ? `; and ${gaps.length - MAX_IN_MESSAGE} more` : '';
  const count =
    gaps.length === 1 ? 'one element with text gets' : `${gaps.length} elements with text get`;
  return [
    createFinding({
      ruleId: colorWithoutBackgroundRule.id,
      wcag: colorWithoutBackgroundRule.wcag,
      tier: colorWithoutBackgroundRule.tier,
      confidence: 0.5,
      engine: ENGINE_NAME,
      page,
      target: { selector: first.selector },
      message: `This page sets colors with HTML attributes, and ${count} only half of a color pair from them: ${described}${more}. People who use their own colors (a user style sheet, or the browser's text and background colors) may get one half replaced and not the other, so text can end up on a background it was never paired with, such as their white text on the page's white table.`,
      fix: colorWithoutBackgroundRule.fix,
      evidence: {
        html: first.tag,
        data: {
          count: gaps.length,
          elements: listed
            .slice(0, MAX_LISTED)
            .map((g) => ({ selector: g.selector, tag: g.tag, gap: g.gap })),
        },
      },
      question: `The listed elements set a text color or a background in HTML without the other half of the pair (W3C failure F24). With your own text and background colors applied (for example, light text on a dark background in a user style sheet), does the text in these elements keep a contrast ratio of at least 4.5:1, or 3:1 for large text?`,
    }),
  ];
}
