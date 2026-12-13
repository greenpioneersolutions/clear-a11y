import type { Page } from '@clear-a11y/browser';
import {
  detectLinkColorOnly,
  LINK_TEXT_CONTRAST,
  linkColorOnlyRule,
  linkTextContrast,
  restCues,
  stateAddsCue,
  type LinkColorOnlyKind,
} from '../rules/link-color-only.js';
import { round, type VisualRun } from './context.js';
import type { LinkCandidate } from './probe.js';

/** Links in text compared with the text around them per page (computed styles, no screenshots). */
const MAX_LINKS = 60;
/** Time for hover styles (and short transitions) to apply. */
const HOVER_WAIT_MS = 150;
/** Links whose hover and focus styles are checked per page (G183); each costs a pointer move. */
const MAX_STATE_CHECKS = 15;

interface States {
  hover?: boolean;
  focus?: boolean;
}

/**
 * G183: a link told apart by a color at least 3:1 against the text also needs a cue other than
 * color when it is hovered and when it has focus. Focus is given by script (the browser shows its
 * focus ring as it does for keyboard focus) and taken away again; hover moves the pointer onto the
 * link's first line. A state that can't be reached is left unmeasured.
 */
async function measureStates(page: Page, c: LinkCandidate): Promise<States> {
  const out: States = {};
  await page.evaluate((id) => window.__ca11yVisual.focus(id), c.id);
  const focused = await page.evaluate((id) => {
    const style = window.__ca11yVisual.linkStyle(id);
    window.__ca11yVisual.blur();
    return style;
  }, c.id);
  if (focused) out.focus = stateAddsCue(c.link, focused);
  const point = await page.evaluate((id) => window.__ca11yVisual.linkPoint(id), c.id);
  if (point) {
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(HOVER_WAIT_MS);
    const hovered = await page.evaluate((id) => window.__ca11yVisual.linkStyle(id), c.id);
    if (hovered) out.hover = stateAddsCue(c.link, hovered);
  }
  return out;
}

function describe(
  kind: LinkColorOnlyKind,
  c: LinkCandidate,
  ratio: number | undefined,
  states: States,
): { message: string; question?: string } {
  const r = ratio === undefined ? '' : `${round(ratio)}:1`;
  switch (kind) {
    case 'low-contrast':
      return c.sameLine
        ? {
            message: `The link "${c.name}" has no underline, border, weight or icon, and its color is only ${r} against the text around it (needs ${LINK_TEXT_CONTRAST}:1). People who can't tell the colors apart can't see that it is a link.`,
          }
        : {
            message: `The link "${c.name}" is on its own line among lines of text, and only its color tells it apart from them (${r} against the text, under ${LINK_TEXT_CONTRAST}:1). It has no underline, border, weight or icon.`,
            question:
              'Can people tell this link apart from the lines of text around it without seeing its color?',
          };
    case 'same-style':
      return {
        message: `The link "${c.name}" looks the same as the text around it: the same color, and no underline, border, weight or icon. Nothing shows people that it is a link.`,
        question: 'Is there anything other than the pointer changing that shows this text is a link?',
      };
    case 'no-state-cue': {
      const missing =
        states.hover === false && states.focus === false
          ? 'hovering or focusing it'
          : states.hover === false
            ? 'hovering it'
            : 'focusing it';
      return {
        message: `The link "${c.name}" is told apart from the text around it only by its color (${r}, which meets ${LINK_TEXT_CONTRAST}:1), but ${missing} adds no underline or other cue that isn't color (technique G183).`,
        question:
          'Can people find this link without seeing color, and does it show a cue other than color when hovered and focused?',
      };
    }
    case 'unmeasured':
      return {
        message: `The link "${c.name}" is told apart from the text around it only by its color, and the two colors couldn't be compared (transparency, opacity or a filter changes how they are painted).`,
        question:
          'Does this link have at least 3:1 contrast with the text around it, or another cue such as an underline?',
      };
  }
}

/**
 * SC 1.4.1 for links in text: compares each link's computed style with the text around it. A cue
 * other than color passes (and is recorded, ADR 0003, so axe's open `link-in-text-block` question
 * on that link is settled). Color alone under 3:1 inside a sentence is a `violation` (F73); the
 * cases a person must judge are `needs-review`.
 */
export async function checkLinkColorOnly(run: VisualRun): Promise<void> {
  const { page } = run.ctx;
  const candidates: LinkCandidate[] = await page.evaluate(
    (max) => window.__ca11yVisual.linkCandidates(max),
    MAX_LINKS,
  );
  let stateChecks = 0;
  let moved = false;
  await page.evaluate(() => window.__ca11yVisual.saveScroll());
  try {
    for (const c of candidates) {
      const cues = restCues(c.link, c.text, c.icon);
      const ratio = linkTextContrast(c.link, c.text);
      let states: States = {};
      const needsStates = !cues.length && ratio !== undefined && ratio >= LINK_TEXT_CONTRAST;
      if (needsStates && stateChecks < MAX_STATE_CHECKS && !run.outOfTime(1_000)) {
        stateChecks++;
        moved = true;
        states = await measureStates(page, c);
      }
      const verdict = detectLinkColorOnly({ sameLine: c.sameLine, cues, ratio, ...states });
      if (!verdict) continue;
      const data = {
        method: 'computed-style',
        linkColor: c.link.color,
        textColor: c.text.color,
        ...(ratio !== undefined ? { ratio: round(ratio) } : {}),
        sameLine: c.sameLine,
        ...(states.hover !== undefined ? { hoverCue: states.hover } : {}),
        ...(states.focus !== undefined ? { focusCue: states.focus } : {}),
      };
      if (verdict.pass) {
        run.ctx.recordPass?.({
          ruleId: linkColorOnlyRule.id,
          wcag: linkColorOnlyRule.wcag,
          selector: c.selector,
          evidence: { data: { ...data, cues: verdict.cues } },
        });
        continue;
      }
      const { message, question } = describe(verdict.kind, c, ratio, states);
      await run.emit(linkColorOnlyRule, {
        selector: c.selector,
        tier: verdict.tier,
        message,
        ...(question ? { question } : {}),
        evidence: { data: { ...data, kind: verdict.kind } },
        screenshot: true,
      });
    }
  } finally {
    if (moved) await page.mouse.move(1, 1).catch(() => undefined);
    await page.evaluate(() => window.__ca11yVisual.restoreScroll()).catch(() => undefined);
  }
}
